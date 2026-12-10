// AI 呼叫的錯誤類別（獨立成檔，方便單元測試；index.ts 只能在伺服器端載入）

export class LlmUnavailableError extends Error {
  override name = "LlmUnavailableError";
}

// Gemini 回了不符合 schema 的內容：呼叫端改回「無法判斷」，不可硬猜
export class LlmInvalidOutputError extends Error {
  override name = "LlmInvalidOutputError";
}

// 400/401/403/404 是金鑰或模型設定錯誤，不會自己恢復，要記下來讓開發者知道；
// 429、5xx、逾時屬於暫時忙碌，不記錄以免洗版。回傳狀態碼或 null。
export function llmConfigErrorStatus(e: unknown): string | null {
  if (!(e instanceof LlmUnavailableError)) return null;
  return e.message.match(/^Gemini HTTP (400|401|403|404)$/)?.[1] ?? null;
}
