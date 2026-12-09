import type { Report } from "@/lib/types";

// 追問時送回伺服器的報告摘要。前端（送出）與伺服器（簽追問憑證）用同一個函式整理，內容才會完全一致。
export interface ChatContext {
  message: string;
  verdict: string;
  level: Report["level"];
  scamType: string;
  reasons: string[];
}

export function chatContextOf(report: Report): ChatContext {
  return {
    message: report.message.slice(0, 8000),
    verdict: report.verdict.slice(0, 200),
    level: report.level,
    scamType: report.scamType.slice(0, 40),
    reasons: report.reasons.slice(0, 4).map((r) => r.text.slice(0, 300)),
  };
}
