import { describe, expect, it } from "vitest";
import type { Report } from "@/lib/types";
import { toStoredReport } from "./stored";

const report: Report = {
  level: "high",
  score: 95.4,
  scamType: "假冒客服",
  verdict: "很可能是詐騙，對方要你打 0912-345-678",
  reasons: [{ text: "+60 17 476 0183 是國外號碼" }, { text: "要求匯款到 012-345678901234" }],
  advice: ["不要回撥 0912345678"],
  elderSummary: "",
  elderActions: [],
  quotes: ["請匯到帳號 822-123456789012", "聯絡 a.b@example.com"],
  message: "原文不能被存下來 0912345678",
  urlChecks: [],
  phoneChecks: [],
  similarCases: [],
  provider: "gemini",
  adjustments: [],
  chatToken: "1.x",
};

describe("toStoredReport", () => {
  const stored = toStoredReport(report, "text");

  it("只留報告欄位，不含原文、追問憑證、查證細節", () => {
    expect(Object.keys(stored).sort()).toEqual(
      ["advice", "input_kind", "level", "quotes", "reasons", "scam_type", "score", "verdict"].sort(),
    );
    expect(JSON.stringify(stored)).not.toContain("原文不能被存下來");
    expect(stored.score).toBe(95);
  });

  it("結論、理由、建議、可疑句都遮蔽個資", () => {
    const all = JSON.stringify(stored);
    for (const pii of ["0912-345-678", "0912345678", "476 0183", "345678901234", "123456789012", "a.b@example.com"]) {
      expect(all).not.toContain(pii);
    }
  });
});
