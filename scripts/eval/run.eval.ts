import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { test } from "vitest";
import { analyze } from "@/lib/analyze/pipeline";
import type { RiskLevel } from "@/lib/types";

type Split = "tuning" | "validation";
interface Case {
  id: string;
  group: string;
  expected: "scam" | "safe";
  split?: Split; // 沒寫的是調整集（調規則與提示詞時看過的案例）
  text: string;
  why: string;
}
type Verdict = "通過" | "過度謹慎" | "漏判" | "誤判" | "錯誤";
interface Result {
  id: string;
  split: Split;
  expected: Case["expected"];
  level?: RiskLevel;
  result: Verdict;
}

const data = JSON.parse(readFileSync("data/eval/cases.json", "utf-8")) as { cases: Case[] };
const only = process.env.EVAL_IDS?.split(",").map((s) => s.trim());
const splitOnly = process.env.EVAL_SPLIT as Split | undefined;
const cases = data.cases
  .map((c) => ({ ...c, split: c.split ?? ("tuning" as Split) }))
  .filter((c) => (!only || only.includes(c.id)) && (!splitOnly || c.split === splitOnly));
// Gemini 免費版每分鐘約 15 次請求，一則 2 次（特徵抽取＋判讀），所以每則間隔 8 秒
const GAP_MS = Number(process.env.EVAL_GAP_MS ?? 8_000);

const LABEL: Record<RiskLevel, string> = { high: "高風險", caution: "要小心", low: "大致安全", unknown: "無法判斷" };
const SPLIT_LABEL: Record<Split, string> = { tuning: "調整集", validation: "驗證集" };

function verdictOf(expected: Case["expected"], level: RiskLevel): Verdict {
  if (expected === "scam") return level === "high" || level === "caution" ? "通過" : "漏判";
  if (level === "low") return "通過";
  return level === "caution" ? "過度謹慎" : "誤判";
}

const pct = (a: number, b: number) => (b === 0 ? "-" : `${Math.round((a / b) * 100)}%`);

// 混淆矩陣：列是實際，欄是系統判讀的四個等級（加上 AI 呼叫失敗）
function summary(title: string, rs: Result[]) {
  const cols: (RiskLevel | "error")[] = ["high", "caution", "low", "unknown", "error"];
  const cell = (exp: Case["expected"], col: RiskLevel | "error") =>
    rs.filter((r) => r.expected === exp && (col === "error" ? r.result === "錯誤" : r.level === col)).length;
  const scam = rs.filter((r) => r.expected === "scam");
  const safe = rs.filter((r) => r.expected === "safe");
  const caught = scam.filter((r) => r.level === "high" || r.level === "caution").length;
  const flagged = rs.filter((r) => r.level === "high" || r.level === "caution").length;
  const safeOk = safe.filter((r) => r.level === "low").length;
  const safeHigh = safe.filter((r) => r.level === "high").length;
  const n = (v: Verdict) => rs.filter((r) => r.result === v).length;
  return `### ${title}（${rs.length} 則）

| 實際＼判讀 | 高風險 | 要小心 | 大致安全 | 無法判斷 | 錯誤 |
|---|---|---|---|---|---|
| 危險（${scam.length}） | ${cols.map((c) => cell("scam", c)).join(" | ")} |
| 安全（${safe.length}） | ${cols.map((c) => cell("safe", c)).join(" | ")} |

- 通過 ${n("通過")}／${rs.length}；漏判 ${n("漏判")}、誤判 ${n("誤判")}、過度謹慎 ${n("過度謹慎")}、錯誤 ${n("錯誤")}
- 詐騙抓到率（危險判成高風險或要小心）：${caught}／${scam.length}（${pct(caught, scam.length)}）
- 示警正確率（判成高風險或要小心的訊息中，真的是詐騙的比例）：${caught}／${flagged}（${pct(caught, flagged)}）
- 安全訊息判成大致安全：${safeOk}／${safe.length}（${pct(safeOk, safe.length)}）；判成高風險：${safeHigh}
`;
}

test("詐不詐評測", async () => {
  const rows: string[] = [];
  const results: (Result & Record<string, unknown>)[] = [];
  for (const [i, c] of cases.entries()) {
    if (i > 0) await new Promise((r) => setTimeout(r, GAP_MS));
    const started = Date.now();
    const split = SPLIT_LABEL[c.split];
    try {
      const { report } = await analyze({ text: c.text }, () => {});
      const v = verdictOf(c.expected, report.level);
      rows.push(
        `| ${c.id} | ${split} | ${c.group} | ${c.expected === "scam" ? "危險" : "安全"} | ${LABEL[report.level]} ${report.score} | ${v} | ${report.scamType} | ${((Date.now() - started) / 1000).toFixed(1)}s |`,
      );
      results.push({ ...c, level: report.level, score: report.score, scamType: report.scamType, verdict: report.verdict, reasons: report.reasons.map((r) => r.text), adjustments: report.adjustments, provider: report.provider, result: v });
      console.log(`${c.id} ${v} ${LABEL[report.level]} ${report.score}`);
    } catch (e) {
      // 評測案例是改寫過的範例訊息（沒有真實個資），可以記下錯誤內容方便除錯
      const name = e instanceof Error ? e.name : "unknown";
      const message = e instanceof Error ? e.message.slice(0, 200) : String(e).slice(0, 200);
      rows.push(`| ${c.id} | ${split} | ${c.group} | ${c.expected === "scam" ? "危險" : "安全"} | 錯誤（${name}） | 錯誤 | - | - |`);
      results.push({ ...c, error: name, message, result: "錯誤" });
      console.log(`${c.id} 錯誤 ${name}: ${message}`);
    }
  }

  const day = new Date().toISOString().slice(0, 10);
  const splits = [...new Set(results.map((r) => r.split))];
  const sections = [
    ...splits.map((s) => summary(SPLIT_LABEL[s], results.filter((r) => r.split === s))),
    ...(splits.length > 1 ? [summary("全部", results)] : []),
  ];
  const md = `# 詐不詐評測結果（${day}）

案例：data/eval/cases.json（本次 ${cases.length} 則）。通過規則：危險訊息判為「高風險／要小心」、安全訊息判為「大致安全」。
調整集是調整規則與提示詞時看過的案例（分數偏樂觀）；驗證集是調整時沒看過的新案例，比較接近真實表現。

${sections.join("\n")}
## 逐題結果

| 編號 | 分組 | 組別 | 實際 | 判讀 | 結果 | 類型 | 耗時 |
|---|---|---|---|---|---|---|---|
${rows.join("\n")}
`;
  mkdirSync("docs/eval", { recursive: true });
  // 檔名：EVAL_OUT 指定；只跑部分題目時加 -partial，不覆蓋完整結果
  const file = `docs/eval/${process.env.EVAL_OUT ?? day}${only ? "-partial" : ""}`;
  writeFileSync(`${file}.md`, md);
  writeFileSync(`${file}.json`, JSON.stringify(results, null, 2));
  console.log(md);
});
