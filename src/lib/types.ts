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

// 電話查證（規則判斷＋比對本站的社群回報號碼表，不連線查詢第三方）
export interface PhoneCheck {
  display: string; // 訊息中的原樣寫法
  digits: string; // 國內號碼為 0 開頭數字；國外號碼為 + 加數字
  kind: PhoneKind;
  flags: PhoneFlag[];
  reports?: PhoneReports; // 有 community_reported 標記時才有
}
// Cofacts 開放資料彙整：號碼出現在幾則被查核為「含有不實訊息」的回報
export interface PhoneReports {
  count: number;
  articleIds: string[]; // Cofacts 文章編號（最多 3 則），連到 cofacts.tw/article/<id>
}
export type PhoneKind = "mobile" | "landline" | "toll_free" | "premium" | "foreign" | "special";
export type PhoneFlag =
  | "intl_display" // 以 +886 國際格式顯示（若是來電，代表從境外撥入）
  | "intl_landline" // +886 加市話：偽裝成國內市話的境外號碼
  | "foreign_country" // 國外號碼
  | "premium_rate" // 0204／0208／0209 高付費語音
  | "spoof_hotline" // +165、+110 冒用
  | "community_reported"; // 出現在 Cofacts 查核為不實的回報中（不實的可能是訊息本身）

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
  phoneChecks: PhoneCheck[];
  similarCases: SimilarCase[];
  provider: "gemini";
  adjustments: string[]; // 規則校正紀錄（給使用者看「為什麼分數被調高」）
  chatToken?: string; // 追問憑證（/api/analyze 簽發），只在瀏覽器記憶體帶回 /api/chat，不落地
  saved?: boolean; // 已存進登入者的「我的紀錄」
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
  | "image_unavailable" // 讀不出截圖內容
  | "ai_unavailable" // 主要與備用模型都忙碌或逾時
  | "ai_quota" // 主要與備用模型今日額度都用完
  | "ai_empty" // AI 沒有回內容（例如被安全機制擋下）
  | "internal";

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}
