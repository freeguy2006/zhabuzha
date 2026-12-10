// 登入者的判讀紀錄要存什麼（純函式，有單元測試）：只存報告，不存原文、截圖、網址與電話查證細節；
// 文字一律先遮蔽個資（理由裡可能有電話號碼、可疑句可能有帳號）。
import { maskPII } from "@/lib/privacy/pii";
import type { Report } from "@/lib/types";

export type InputKind = "text" | "image" | "url" | "mixed" | "phone";

export interface StoredReport {
  input_kind: InputKind;
  level: Report["level"];
  score: number;
  scam_type: string;
  verdict: string;
  reasons: string[];
  advice: string[];
  quotes: string[];
}

export function toStoredReport(report: Report, inputKind: InputKind): StoredReport {
  return {
    input_kind: inputKind,
    level: report.level,
    score: Math.max(0, Math.min(100, Math.round(report.score))),
    scam_type: report.scamType.slice(0, 40),
    verdict: maskPII(report.verdict).slice(0, 300),
    reasons: report.reasons.slice(0, 8).map((r) => maskPII(r.text).slice(0, 500)),
    advice: report.advice.slice(0, 8).map((a) => maskPII(a).slice(0, 300)),
    quotes: report.quotes.slice(0, 10).map((q) => maskPII(q).slice(0, 300)),
  };
}
