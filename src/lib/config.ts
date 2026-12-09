import "server-only";

// 伺服器端設定集中處：金鑰只從這裡讀，缺少時給明確錯誤
function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`缺少環境變數 ${name}`);
  return v;
}

export const env = {
  groqKey: () => required("GROQ_API_KEY"),
  geminiKey: () => process.env.GEMINI_API_KEY ?? "",
  supabaseUrl: () => required("NEXT_PUBLIC_SUPABASE_URL"),
  supabaseSecret: () => required("SUPABASE_SECRET_KEY"),
  ipSalt: () => required("IP_HASH_SALT"),
  // 本機開發未設定時使用 Cloudflare 官方「永遠通過」測試金鑰；正式環境缺金鑰一律失敗（fail closed）
  turnstileSecret: () => {
    const v = process.env.TURNSTILE_SECRET_KEY;
    if (v) return v;
    if (process.env.VERCEL_ENV === "production") throw new Error("缺少環境變數 TURNSTILE_SECRET_KEY");
    return "1x0000000000000000000000000000000AA";
  },
};

export const models = {
  vision: "qwen/qwen3.8-27b", // Groq：讀截圖
  extract: "openai/gpt-oss-20b", // Groq：特徵抽取（額度與 120b 分開計）
  judge: "openai/gpt-oss-120b", // Groq：最終判讀、追問
  fallback: "gemini-flash-lite-latest", // Gemini 備援（只送遮蔽後文字）
  embed: "gemini-embedding-2",
} as const;

export const limits = {
  analyzePerDay: 10, // 訪客每 IP 每天判讀次數
  chatPerDay: 30, // 訪客每 IP 每天追問總數
  chatPerReport: 5, // 每份報告追問題數
  textMaxChars: 4000,
  imageMaxBytes: 3_000_000, // base64 解碼後
  ragMinSimilarity: 0.62,
  llmTimeoutMs: 25_000,
  rdapTimeoutMs: 3_000,
} as const;
