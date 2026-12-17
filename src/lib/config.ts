import "server-only";

// 伺服器端設定集中處：金鑰只從這裡讀，缺少時給明確錯誤
function required(name: string): string {
  // 貼金鑰時常多帶空白或換行，統一去掉
  const v = process.env[name]?.trim();
  if (!v) throw new Error(`缺少環境變數 ${name}`);
  return v;
}

export const env = {
  geminiKey: () => required("GEMINI_API_KEY"),
  supabaseUrl: () => required("NEXT_PUBLIC_SUPABASE_URL"),
  supabaseSecret: () => required("SUPABASE_SECRET_KEY"),
  supabasePublishable: () => required("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"),
  ipSalt: () => required("IP_HASH_SALT"),
  // 本機開發未設定時使用 Cloudflare 官方「永遠通過」測試金鑰；正式環境缺金鑰一律失敗（fail closed）
  turnstileSecret: () => {
    const v = process.env.TURNSTILE_SECRET_KEY;
    if (v) return v;
    if (process.env.VERCEL_ENV === "production") throw new Error("缺少環境變數 TURNSTILE_SECRET_KEY");
    return "1x0000000000000000000000000000000AA";
  },
};

// 全部使用 Google Gemini（免費版）。flash-lite 速度快（一次判讀約 3 秒），評測 23/24
export const models = {
  vision: "gemini-flash-lite-latest", // 讀截圖
  extract: "gemini-flash-lite-latest", // 特徵抽取
  judge: "gemini-flash-lite-latest", // 最終判讀
  chat: "gemini-flash-lite-latest", // 追問
  embed: "gemini-embedding-2",
  // 主要模型過載、逾時或額度滿時接手（額度按模型分開算）。2026-12-17 評測 39/40，與主要模型相同
  backup: "gemini-3.1-flash-lite",
} as const;

export const limits = {
  analyzePerDay: 10, // 訪客每 IP 每天判讀次數
  chatPerDay: 30, // 訪客每 IP 每天追問總數
  analyzePerDayUser: 20, // 登入者每天判讀次數（使用者 12/11 決定）
  chatPerDayUser: 60, // 登入者每天追問總數
  chatPerReport: 5, // 每份報告追問題數
  textMaxChars: 4000,
  imageMaxBytes: 3_000_000, // base64 解碼後
  ragMinSimilarity: 0.62,
  llmTimeoutMs: 15_000, // 單次文字呼叫；逾時就換備用模型
  visionTimeoutMs: 15_000, // 單次讀截圖；逾時就換備用模型
  analyzeBudgetMs: 55_000, // 一次判讀的總時間（伺服器上限 60 秒）
  chatBudgetMs: 27_000, // 一次追問的總時間（伺服器上限 30 秒）
  rdapTimeoutMs: 3_000,
} as const;
