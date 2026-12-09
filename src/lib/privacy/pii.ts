// 個資遮蔽：送 Gemini 前、存登入者報告前使用。
// 只遮「可識別個人」的資料；網址、官方客服電話（例如 165、1911）保留，因為判讀需要。

const KEEP_NUMBERS = new Set(["165", "110", "119", "113", "1911", "1999", "1922", "111"]);

const patterns: { name: string; re: RegExp; mask: string }[] = [
  // Email
  { name: "email", re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, mask: "[Email]" },
  // 身分證字號、居留證（新式）
  { name: "id", re: /\b[A-Z][1289]\d{8}\b/g, mask: "[身分證字號]" },
  // 信用卡號（13–19 碼，可含空白或-）
  { name: "card", re: /\b(?:\d[ -]?){12,18}\d\b/g, mask: "[卡號或帳號]" },
  // 台灣手機：09xx-xxx-xxx、+886 9xx…
  {
    name: "mobile",
    re: /(?:\+?886[- ]?|0)9\d{2}[- ]?\d{3}[- ]?\d{3}/g,
    mask: "[手機號碼]",
  },
  // 其他「+」開頭的國際號碼（+63 917 123 4567、+886 2 2745 8080）；+165、+110 由 KEEP_NUMBERS 保留
  { name: "intl", re: /\+\s?\d{1,3}[\s-]?(?:\d[\s-]?){5,12}\d/g, mask: "[電話號碼]" },
  // 市話：(02)2345-6789、02-23456789
  { name: "landline", re: /\(?0[2-8]\)?[- ]?\d{3,4}[- ]?\d{4}\b/g, mask: "[電話號碼]" },
  // 銀行帳號：10–16 位連續數字
  { name: "account", re: /\b\d{10,16}\b/g, mask: "[卡號或帳號]" },
];

export function maskPII(text: string): string {
  let out = text;
  for (const p of patterns) {
    out = out.replace(p.re, (m) => (KEEP_NUMBERS.has(m.replace(/\D/g, "")) ? m : p.mask));
  }
  return out;
}
