import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { test } from "vitest";
import { analyze } from "@/lib/analyze/pipeline";
import type { RiskLevel } from "@/lib/types";

interface Case {
  id: string;
  group: string;
  expected: "scam" | "safe";
  text: string;
  why: string;
}

const data = JSON.parse(readFileSync("data/eval/cases.json", "utf-8")) as { cases: Case[] };
const only = process.env.EVAL_IDS?.split(",").map((s) => s.trim());
const cases = only ? data.cases.filter((c) => only.includes(c.id)) : data.cases;
// Gemini 免費版每分鐘約 15 次請求，一則 2 次（特徵抽取＋判讀），所以每則間隔 8 秒
const GAP_MS = Number(process.env.EVAL_GAP_MS ?? 8_000);

const LABEL: Record<RiskLevel, string> = { high: "高風險", caution: "要小心", low: "大致安全", unknown: "無法判斷" };

function verdictOf(expected: Case["expected"], level: RiskLevel): "通過" | "過度謹慎" | "漏判" | "誤判" {
  if (expected === "scam") return level === "high" || level === "caution" ? "通過" : "漏判";
  if (level === "low") return "通過";
  return level === "caution" ? "過度謹慎" : "誤判";
}

test("詐不詐評測", async () => {
  const rows: string[] = [];
  const results: unknown[] = [];
  for (const [i, c] of cases.entries()) {
    if (i > 0) await new Promise((r) => setTimeout(r, GAP_MS));
    const started = Date.now();
    try {
      const { report } = await analyze({ text: c.text }, () => {});
      const v = verdictOf(c.expected, report.level);
      const line = `| ${c.id} | ${c.group} | ${c.expected === "scam" ? "危險" : "安全"} | ${LABEL[report.level]} ${report.score} | ${v} | ${report.scamType} | ${report.provider} | ${((Date.now() - started) / 1000).toFixed(1)}s |`;
      rows.push(line);
      results.push({ ...c, level: report.level, score: report.score, scamType: report.scamType, verdict: report.verdict, reasons: report.reasons.map((r) => r.text), adjustments: report.adjustments, provider: report.provider, result: v });
      console.log(`${c.id} ${v} ${LABEL[report.level]} ${report.score} ${report.provider}`);
    } catch (e) {
      // 評測案例是改寫過的範例訊息（沒有真實個資），可以記下錯誤內容方便除錯
      const name = e instanceof Error ? e.name : "unknown";
      const message = e instanceof Error ? e.message.slice(0, 200) : String(e).slice(0, 200);
      rows.push(`| ${c.id} | ${c.group} | ${c.expected === "scam" ? "危險" : "安全"} | 錯誤（${name}） | 錯誤 | - | - | - |`);
      results.push({ ...c, error: name, message, result: "錯誤" });
      console.log(`${c.id} 錯誤 ${name}: ${message}`);
    }
  }

  const count = (v: string) => results.filter((r) => (r as { result?: string }).result === v).length;
  const day = new Date().toISOString().slice(0, 10);
  const md = `# 詐不詐評測結果（${day}）

案例：data/eval/cases.json（${cases.length} 則）。通過規則：危險訊息判為「高風險／要小心」、安全訊息判為「大致安全」。

- 通過 ${count("通過")}／${cases.length}
- 漏判（危險判成安全）${count("漏判")}
- 誤判（安全判成高風險）${count("誤判")}
- 過度謹慎（安全判成要小心）${count("過度謹慎")}
- 錯誤（AI 服務呼叫失敗，未判讀）${count("錯誤")}

| 編號 | 組別 | 實際 | 判讀 | 結果 | 類型 | AI | 耗時 |
|---|---|---|---|---|---|---|---|
${rows.join("\n")}
`;
  mkdirSync("docs/eval", { recursive: true });
  // 只跑部分題目（EVAL_IDS）時另存，不覆蓋完整結果
  const file = `docs/eval/${day}${only ? "-partial" : ""}`;
  writeFileSync(`${file}.md`, md);
  writeFileSync(`${file}.json`, JSON.stringify(results, null, 2));
  console.log(md);
});
