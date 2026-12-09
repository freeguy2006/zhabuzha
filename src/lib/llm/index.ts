import "server-only";
import { z } from "zod";
import { env, limits, models } from "@/lib/config";
import { maskPII } from "@/lib/privacy/pii";

// 所有 AI 呼叫的統一入口：換模型只改 config.ts。
// 規則：Groq 為主；Groq 額滿（429）、故障（5xx）或逾時才改用 Gemini，且送出前一律遮蔽個資。

export type Provider = "groq" | "gemini";

export class LlmUnavailableError extends Error {}

type GroqModel = keyof Pick<typeof models, "extract" | "judge">;

interface JsonCall<T extends z.ZodType> {
  model: GroqModel;
  system: string;
  user: string;
  schema: T;
  schemaName: string;
}

function jsonSchemaOf(schema: z.ZodType) {
  const out = z.toJSONSchema(schema, { target: "draft-7" }) as Record<string, unknown>;
  delete out.$schema;
  return out;
}

function isRetryable(status: number) {
  return status === 429 || status >= 500;
}

async function groqChat(body: Record<string, unknown>): Promise<string> {
  let res: Response;
  try {
    res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.groqKey()}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(limits.llmTimeoutMs),
    });
  } catch {
    throw new LlmUnavailableError("Groq 逾時或連線失敗");
  }
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    if (isRetryable(res.status)) throw new LlmUnavailableError(`Groq HTTP ${res.status}`);
    throw new Error(`Groq HTTP ${res.status}：${detail}`);
  }
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const content = data.choices?.[0]?.message?.content;
  if (!content) throw new LlmUnavailableError("Groq 回傳空內容");
  return content;
}

async function geminiGenerate(system: string, user: string, json: boolean): Promise<string> {
  const key = env.geminiKey();
  if (!key) throw new LlmUnavailableError("未設定 Gemini 金鑰");
  let res: Response;
  try {
    res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${models.fallback}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [{ text: user }] }],
          generationConfig: json ? { responseMimeType: "application/json", temperature: 0.2 } : { temperature: 0.4 },
        }),
        signal: AbortSignal.timeout(limits.llmTimeoutMs),
      },
    );
  } catch {
    throw new LlmUnavailableError("Gemini 逾時或連線失敗");
  }
  if (!res.ok) throw new LlmUnavailableError(`Gemini HTTP ${res.status}`);
  const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("");
  if (!text) throw new LlmUnavailableError("Gemini 回傳空內容");
  return text;
}

function parseJson<T extends z.ZodType>(raw: string, schema: T): z.infer<T> {
  const cleaned = raw.replace(/^```(?:json)?\s*|\s*```$/g, "").trim();
  return schema.parse(JSON.parse(cleaned));
}

// 結構化輸出：Groq 用 json_schema strict；Gemini 備援時把 schema 寫進提示並以 zod 驗證
export async function callJson<T extends z.ZodType>(
  call: JsonCall<T>,
): Promise<{ data: z.infer<T>; provider: Provider }> {
  try {
    const raw = await groqChat({
      model: models[call.model],
      messages: [
        { role: "system", content: call.system },
        { role: "user", content: call.user },
      ],
      response_format: {
        type: "json_schema",
        json_schema: { name: call.schemaName, strict: true, schema: jsonSchemaOf(call.schema) },
      },
      reasoning_effort: call.model === "judge" ? "medium" : "low",
      temperature: 0.2,
    });
    return { data: parseJson(raw, call.schema), provider: "groq" };
  } catch (e) {
    if (!(e instanceof LlmUnavailableError)) throw e;
  }
  const schemaText = JSON.stringify(jsonSchemaOf(call.schema));
  const raw = await geminiGenerate(
    `${call.system}\n\n只輸出符合以下 JSON Schema 的 JSON，不要其他文字：\n${schemaText}`,
    maskPII(call.user),
    true,
  );
  return { data: parseJson(raw, call.schema), provider: "gemini" };
}

// 一般文字回覆（追問用）
export async function callText(system: string, messages: { role: "user" | "assistant"; content: string }[]) {
  try {
    const text = await groqChat({
      model: models.judge,
      messages: [{ role: "system", content: system }, ...messages],
      reasoning_effort: "low",
      temperature: 0.3,
      max_completion_tokens: 700,
    });
    return { text, provider: "groq" as Provider };
  } catch (e) {
    if (!(e instanceof LlmUnavailableError)) throw e;
  }
  const transcript = messages.map((m) => `${m.role === "user" ? "使用者" : "助理"}：${m.content}`).join("\n\n");
  const text = await geminiGenerate(system, maskPII(transcript), false);
  return { text, provider: "gemini" as Provider };
}

// 讀截圖：只用 Groq 視覺模型；失敗時不送 Gemini（截圖無法遮蔽個資）
export const ocrSchema = z.object({
  transcript: z.string(),
  image_description: z.string(),
});

export async function readScreenshot(dataUrl: string, system: string): Promise<z.infer<typeof ocrSchema>> {
  const raw = await groqChat({
    model: models.vision,
    messages: [
      { role: "system", content: system },
      {
        role: "user",
        content: [
          { type: "text", text: "請依指示處理這張截圖，輸出 JSON。" },
          { type: "image_url", image_url: { url: dataUrl } },
        ],
      },
    ],
    response_format: { type: "json_object" },
    temperature: 0.1,
    max_completion_tokens: 2000,
  });
  return parseJson(raw, ocrSchema);
}

// 查詢向量（只送不含個資的特徵摘要）
export async function embedQuery(text: string): Promise<number[] | null> {
  const key = env.geminiKey();
  if (!key) return null;
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${models.embed}:embedContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          content: { parts: [{ text: `task: search result | query: ${text}` }] },
          output_dimensionality: 768,
        }),
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { embedding?: { values?: number[] } };
    return data.embedding?.values ?? null;
  } catch {
    return null;
  }
}
