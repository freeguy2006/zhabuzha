import "server-only";
import { z } from "zod";
import { env, limits, models } from "@/lib/config";
import { maskPII } from "@/lib/privacy/pii";

// 所有 AI 呼叫的統一入口：換模型只改 config.ts。
// 規則：Groq 為主；Groq 額滿（429）、故障（5xx）或逾時才改用 Gemini，且送出前一律遮蔽個資。

export type Provider = "groq" | "gemini";

export class LlmUnavailableError extends Error {
  override name = "LlmUnavailableError";
}
// Groq 與 Gemini 都回了不符合 schema 的內容：呼叫端改回「無法判斷」，不可硬猜
export class LlmInvalidOutputError extends Error {
  override name = "LlmInvalidOutputError";
}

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

// 429 額滿、5xx 故障、413 單次請求超過每分鐘額度、400 json_validate_failed（結構化輸出偶爾
// 產生不合 schema 的 JSON）都改用 Gemini；其他 4xx 多半是設定錯誤，直接報錯
function isRetryable(status: number, code: string) {
  return status === 429 || status === 413 || status >= 500 || (status === 400 && code === "json_validate_failed");
}

// 回傳錯誤代碼；額度錯誤再附上是哪一種額度（TPM 每分鐘 tokens、TPD 每日 tokens、RPM、RPD）
function groqErrorCode(body: string): string {
  try {
    const err = (JSON.parse(body) as { error?: { code?: unknown; message?: unknown } }).error;
    const code = typeof err?.code === "string" ? err.code : "";
    const limit = typeof err?.message === "string" ? /\((TPM|TPD|RPM|RPD)\)/.exec(err.message)?.[1] : undefined;
    return limit ? `${code} ${limit}` : code;
  } catch {
    return "";
  }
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
    // 錯誤本文可能夾帶模型產生的內容（含使用者訊息片段），只留錯誤代碼
    const code = groqErrorCode(await res.text());
    if (isRetryable(res.status, code)) throw new LlmUnavailableError(`Groq HTTP ${res.status} ${code}`.trim());
    throw new Error(`Groq HTTP ${res.status} ${code}`.trim());
  }
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const content = data.choices?.[0]?.message?.content;
  if (!content) throw new LlmUnavailableError("Groq 回傳空內容");
  return content;
}

// 測試備援路徑用：非正式環境設 LLM_FORCE_GEMINI=1 時跳過 Groq（送 Gemini 前仍會遮蔽個資）
function forceGemini() {
  return process.env.LLM_FORCE_GEMINI === "1" && process.env.VERCEL_ENV !== "production";
}

// 改用 Gemini 時記下原因：只有狀態碼與錯誤代碼，不含任何訊息內容
function noteFallback(reason: string) {
  console.warn("groq fallback:", reason);
}

async function geminiGenerate(system: string, user: string, jsonSchema?: object): Promise<string> {
  // Gemini 免費版常回 503（模型過載），通常幾秒內恢復：重試一次
  for (let attempt = 0; ; attempt++) {
    try {
      return await geminiOnce(system, user, jsonSchema);
    } catch (e) {
      const overloaded = e instanceof LlmUnavailableError && /HTTP (500|503)/.test(e.message);
      if (!overloaded || attempt >= 1) throw e;
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
}

async function geminiOnce(system: string, user: string, jsonSchema?: object): Promise<string> {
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
          // 有 schema 時用 Gemini 的結構化輸出強制格式（只寫在提示詞裡常常不符合 schema）
          generationConfig: jsonSchema
            ? { responseMimeType: "application/json", responseJsonSchema: jsonSchema, temperature: 0.2 }
            : { temperature: 0.4 },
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

// 結構化輸出：Groq 用 json_schema strict；Gemini 用 responseJsonSchema；兩者都再以 zod 驗證
export async function callJson<T extends z.ZodType>(
  call: JsonCall<T>,
): Promise<{ data: z.infer<T>; provider: Provider }> {
  const schema = jsonSchemaOf(call.schema);
  try {
    if (forceGemini()) throw new LlmUnavailableError("LLM_FORCE_GEMINI");
    const raw = await groqChat({
      model: models[call.model],
      messages: [
        { role: "system", content: call.system },
        { role: "user", content: call.user },
      ],
      response_format: {
        type: "json_schema",
        json_schema: { name: call.schemaName, strict: true, schema },
      },
      reasoning_effort: call.model === "judge" ? "medium" : "low",
      temperature: 0.2,
    });
    // 內容不符 schema 也改用 Gemini 再試一次
    const parsed = tryParseJson(raw, call.schema);
    if (parsed.ok) return { data: parsed.data, provider: "groq" };
    noteFallback(`${call.schemaName} 不符合 schema`);
  } catch (e) {
    if (!(e instanceof LlmUnavailableError)) throw e;
    noteFallback(e.message);
  }
  const raw = await geminiGenerate(`${call.system}\n\n只輸出 JSON。`, maskPII(call.user), schema);
  const parsed = tryParseJson(raw, call.schema);
  if (!parsed.ok) throw new LlmInvalidOutputError(`${call.schemaName} 不符合 schema`);
  return { data: parsed.data, provider: "gemini" };
}

function tryParseJson<T extends z.ZodType>(
  raw: string,
  schema: T,
): { ok: true; data: z.infer<T> } | { ok: false } {
  try {
    return { ok: true, data: parseJson(raw, schema) };
  } catch {
    return { ok: false };
  }
}

// 一般文字回覆（追問用）
export async function callText(system: string, messages: { role: "user" | "assistant"; content: string }[]) {
  try {
    if (forceGemini()) throw new LlmUnavailableError("LLM_FORCE_GEMINI");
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
    noteFallback(e.message);
  }
  const transcript = messages.map((m) => `${m.role === "user" ? "使用者" : "助理"}：${m.content}`).join("\n\n");
  const text = await geminiGenerate(system, maskPII(transcript));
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
  const parsed = tryParseJson(raw, ocrSchema);
  if (!parsed.ok) throw new LlmInvalidOutputError("ocr 不符合 schema");
  return parsed.data;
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
