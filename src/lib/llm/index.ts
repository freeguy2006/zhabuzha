import "server-only";
import { z } from "zod";
import { env, limits, models } from "@/lib/config";
import { maskPII } from "@/lib/privacy/pii";

// 所有 AI 呼叫的統一入口：換模型只改 config.ts。
// 規則：全部使用 Google Gemini。文字送出前一律遮蔽個資；截圖無法遮蔽，原圖送出（介面上已提醒使用者先裁掉個資）。

export type Provider = "gemini";

export { LlmInvalidOutputError, LlmUnavailableError } from "./errors";
export { configFailures, failureSummary, newTrace, type LlmTrace } from "./failover";
import { httpFailCode, LlmInvalidOutputError, LlmUnavailableError } from "./errors";
import { withFailover, type LlmTrace } from "./failover";

type TextModel = keyof Pick<typeof models, "extract" | "judge" | "chat">;

interface JsonCall<T extends z.ZodType> {
  model: Exclude<TextModel, "chat">;
  system: string;
  user: string;
  schema: T;
  schemaName: string;
  trace: LlmTrace;
  reserveMs?: number; // 留給後面步驟的時間
}

type Part = { text: string } | { inlineData: { mimeType: string; data: string } };

function jsonSchemaOf(schema: z.ZodType) {
  const out = z.toJSONSchema(schema, { target: "draft-7" }) as Record<string, unknown>;
  delete out.$schema;
  return out;
}

type Body = { system: string; contents: { role: "user" | "model"; parts: Part[] }[]; jsonSchema?: object; temperature: number };

// 主要模型失敗就換備用模型。2026-12-16 正式站遇到 Gemini 過載數分鐘，只對同一個模型重試 7 秒救不回來。
function gemini(model: string, body: Body, trace: LlmTrace, opts: { timeoutMs: number; reserveMs?: number }): Promise<string> {
  return withFailover([model, models.backup], trace, opts, (m, timeoutMs) => geminiOnce(m, body, timeoutMs));
}

const isTimeout = (e: unknown) => e instanceof Error && e.name === "TimeoutError";

async function geminiOnce(model: string, body: Body, timeoutMs: number): Promise<string> {
  const key = env.geminiKey();
  let res: Response;
  try {
    res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: body.system }] },
        contents: body.contents,
        // 有 schema 時用 Gemini 的結構化輸出強制格式
        generationConfig: body.jsonSchema
          ? { responseMimeType: "application/json", responseJsonSchema: body.jsonSchema, temperature: body.temperature }
          : { temperature: body.temperature },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    throw new LlmUnavailableError(isTimeout(e) ? "timeout" : "network");
  }
  // 錯誤本文可能夾帶送出的內容，只轉成固定代碼
  if (!res.ok) throw new LlmUnavailableError(httpFailCode(res.status, await res.text().catch(() => "")));
  let data: { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  try {
    data = await res.json();
  } catch (e) {
    throw new LlmUnavailableError(isTimeout(e) ? "timeout" : "network");
  }
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("");
  if (!text) throw new LlmUnavailableError("empty");
  return text;
}

function parseJson<T extends z.ZodType>(raw: string, schema: T): z.infer<T> {
  const cleaned = raw.replace(/^```(?:json)?\s*|\s*```$/g, "").trim();
  return schema.parse(JSON.parse(cleaned));
}

function tryParseJson<T extends z.ZodType>(raw: string, schema: T): { ok: true; data: z.infer<T> } | { ok: false } {
  try {
    return { ok: true, data: parseJson(raw, schema) };
  } catch {
    return { ok: false };
  }
}

// 結構化輸出：Gemini responseJsonSchema 強制格式，再以 zod 驗證；不符合時重問一次
export async function callJson<T extends z.ZodType>(
  call: JsonCall<T>,
): Promise<{ data: z.infer<T>; provider: Provider }> {
  const jsonSchema = jsonSchemaOf(call.schema);
  const user = maskPII(call.user);
  for (let attempt = 0; attempt < 2; attempt++) {
    const raw = await gemini(models[call.model], {
      system: call.system,
      contents: [{ role: "user", parts: [{ text: user }] }],
      jsonSchema,
      temperature: 0.2,
    }, call.trace, { timeoutMs: limits.llmTimeoutMs, reserveMs: call.reserveMs });
    const parsed = tryParseJson(raw, call.schema);
    if (parsed.ok) return { data: parsed.data, provider: "gemini" };
  }
  throw new LlmInvalidOutputError(`${call.schemaName} 不符合 schema`);
}

// 一般文字回覆（追問用）
export async function callText(
  system: string,
  messages: { role: "user" | "assistant"; content: string }[],
  trace: LlmTrace,
) {
  const text = await gemini(models.chat, {
    system,
    contents: messages.map((m) => ({
      role: m.role === "user" ? ("user" as const) : ("model" as const),
      parts: [{ text: maskPII(m.content) }],
    })),
    temperature: 0.3,
  }, trace, { timeoutMs: limits.llmTimeoutMs });
  return { text, provider: "gemini" as Provider };
}

// 讀截圖：截圖無法遮蔽個資，原圖送 Gemini（使用者在介面上已被提醒）
export const ocrSchema = z.object({
  transcript: z.string(),
  image_description: z.string(),
});

export async function readScreenshot(
  dataUrl: string,
  system: string,
  trace: LlmTrace,
  reserveMs: number,
): Promise<z.infer<typeof ocrSchema>> {
  const m = /^data:(image\/[a-z+.-]+);base64,(.+)$/i.exec(dataUrl);
  if (!m) throw new LlmInvalidOutputError("截圖格式不正確");
  const raw = await gemini(models.vision, {
    system,
    contents: [
      {
        role: "user",
        parts: [{ text: "請依指示處理這張截圖，輸出 JSON。" }, { inlineData: { mimeType: m[1], data: m[2] } }],
      },
    ],
    jsonSchema: jsonSchemaOf(ocrSchema),
    temperature: 0.1,
  }, trace, { timeoutMs: limits.visionTimeoutMs, reserveMs });
  const parsed = tryParseJson(raw, ocrSchema);
  if (!parsed.ok) throw new LlmInvalidOutputError("ocr 不符合 schema");
  return parsed.data;
}

// 查詢向量（只送不含個資的特徵摘要）
export async function embedQuery(text: string): Promise<number[] | null> {
  const key = env.geminiKey();
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${models.embed}:embedContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        content: { parts: [{ text: `task: search result | query: ${text}` }] },
        output_dimensionality: 768,
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { embedding?: { values?: number[] } };
    return data.embedding?.values ?? null;
  } catch {
    return null;
  }
}
