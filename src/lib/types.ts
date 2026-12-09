// 前後端共用的資料型別（不含任何伺服器專用程式碼）

export type RiskLevel = "high" | "caution" | "low" | "unknown";

export interface UrlCheck {
  url: string;
  host: string;
  registrable: string;
  blacklisted: boolean; // 命中政府涉詐網站清單（165 或數位發展部）
  blacklistMatch?: string;
  blacklistSources?: BlacklistSource[];
  blacklistNote?: string; // 數位發展部清單的偽冒對象說明（例：疑似假冒藍新科技）
  flags: UrlFlag[];
  domainAgeDays?: number; // RDAP 註冊天數，查不到為 undefined
  officialBrand?: string; // 網址在該品牌／機關的官方網域上（例：中華電信）
}

export type BlacklistSource = "165" | "moda";

export type UrlFlag =
  | "impersonation" // 網址含官方字眼但不是官方網域
  | "suspicious_tld"
  | "shortener"
  | "ip_address"
  | "punycode"
  | "new_domain"; // 註冊未滿 30 天

export interface SimilarCase {
  title: string;
  source: string;
  similarity: number;
}

export interface Reason {
  text: string;
  quote?: string; // 原文中對應的可疑句（逐字）
}

export interface Report {
  level: RiskLevel;
  score: number; // 0~100
  scamType: string; // 例：假投資、釣魚簡訊；無法判斷時為「無法判斷」
  verdict: string; // 一句話結論
  reasons: Reason[];
  advice: string[];
  elderSummary: string; // 長輩模式一句話
  elderActions: string[]; // 長輩模式三件事
  quotes: string[]; // 已驗證存在於原文的可疑句，用於標色
  message: string; // 判讀所依據的完整文字（使用者輸入＋截圖抄寫），只回給前端顯示，不落地
  urlChecks: UrlCheck[];
  similarCases: SimilarCase[];
  provider: "gemini";
  adjustments: string[]; // 規則校正紀錄（給使用者看「為什麼分數被調高」）
}

export type AnalyzeEvent =
  | { type: "progress"; step: AnalyzeStep }
  | { type: "result"; report: Report }
  | { type: "error"; code: ErrorCode; message: string };

export type AnalyzeStep = "verify" | "ocr" | "urls" | "extract" | "cases" | "judge";

export type ErrorCode =
  | "invalid_input"
  | "turnstile_failed"
  | "rate_limited"
  | "image_unavailable" // 讀截圖的 AI 服務失敗
  | "ai_unavailable"
  | "internal";

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}
