// AI 呼叫的錯誤類別（獨立成檔，方便單元測試；index.ts 只能在伺服器端載入）

// 單次呼叫失敗的原因代碼，會寫進匿名統計與 log，所以只能是固定代碼，不可夾帶 Gemini 回的錯誤內文
export type LlmFailCode =
  | `http_${number}`
  | "quota_day" // 429：今日額度用完
  | "quota_minute" // 429：每分鐘額度用完
  | "timeout"
  | "network"
  | "empty" // 200 但沒有內容（例如被 Gemini 的安全機制擋下）
  | "no_time"; // 這次判讀的時間預算用完，沒有送出

// 給使用者看的原因
export type LlmFailReason = "busy" | "quota" | "empty" | "config";

export class LlmUnavailableError extends Error {
  override name = "LlmUnavailableError";
  constructor(
    readonly code: LlmFailCode,
    readonly reason: LlmFailReason = reasonOf([code]),
  ) {
    super(`Gemini ${code}`);
  }
}

// Gemini 回了不符合 schema 的內容：呼叫端改回「無法判斷」，不可硬猜
export class LlmInvalidOutputError extends Error {
  override name = "LlmInvalidOutputError";
}

// 400／401／403／404 是金鑰或模型設定錯誤，不會自己恢復，要讓開發者知道
export function isConfigError(code: LlmFailCode): boolean {
  return /^http_40[0134]$/.test(code);
}

// 過載、每分鐘額度、斷線通常幾秒內恢復，值得對同一個模型再試；其餘重試也沒用或太花時間
export function isRetryable(code: LlmFailCode): boolean {
  return code === "quota_minute" || code === "network" || /^http_(429|5\d\d)$/.test(code);
}

// 每個模型最後一次的失敗原因 → 對使用者的說法。全部都是同一種才這樣說，否則一律當「忙碌」
export function reasonOf(codes: LlmFailCode[]): LlmFailReason {
  const all = (test: (c: LlmFailCode) => boolean) => codes.length > 0 && codes.every(test);
  if (all((c) => c === "quota_day")) return "quota";
  if (all((c) => c === "empty")) return "empty";
  if (all(isConfigError)) return "config";
  return "busy";
}

// 429 的錯誤內文只用來分辨額度種類，不保留
export function httpFailCode(status: number, body: string): LlmFailCode {
  if (status !== 429) return `http_${status}`;
  if (/PerDay/i.test(body)) return "quota_day";
  if (/PerMinute/i.test(body)) return "quota_minute";
  return "http_429";
}
