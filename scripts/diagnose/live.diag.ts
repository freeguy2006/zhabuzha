import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { afterAll, test } from "vitest";
import { analyze } from "@/lib/analyze/pipeline";

// 實測：用真正的判讀流程輪流跑「文字」和「截圖」，把每一次 Gemini 呼叫（含重試）的
// 狀態碼、耗時、Google 回的額度代號都記下來。正式程式把這些原因合併成同一句話，這裡把它們拆開。
//
//   npm run diagnose
//   DIAG_ROUNDS=5 DIAG_GAP_MS=20000   輪數與間隔（每輪＝文字一次＋截圖一次，正常約 7 次 Gemini 請求）
//   DIAG_TEXT="訊息" DIAG_IMAGE=路徑   換成自己的樣本（報告不會寫入訊息內容）
//   DIAG_MODE=text 或 image            只測一種
// 不經過正式站：不佔每日次數、不寫統計，但使用 .env.local 的 GEMINI_API_KEY，會耗用該金鑰的額度。

const ROUNDS = Number(process.env.DIAG_ROUNDS ?? 3);
const GAP_MS = Number(process.env.DIAG_GAP_MS ?? 20_000);
const MODE = process.env.DIAG_MODE;
const IMAGE = process.env.DIAG_IMAGE ?? "scripts/diagnose/sample.png";
// 和 sample.png 是同一則訊息，這樣文字和截圖的差別只剩輸入方式
const TEXT =
  process.env.DIAG_TEXT ??
  "【遠通電收】您的車輛有一筆ETC通行費欠費$43元未繳，逾期將加收罰鍰300元，請立即繳納：https://fetc-pay.vip/tw";

interface Call {
  stage: "ocr" | "extract" | "judge" | "embed";
  cause: string;
  http?: number;
  ms: number;
  quotaId?: string;
  quotaValue?: string;
  retryDelay?: string;
  model?: string;
}
interface Run {
  at: string;
  input: "text" | "image";
  ok: boolean;
  error?: string;
  ms: number;
  featuresSkipped: boolean;
  calls: Call[];
}

let calls: Call[] = [];
const realFetch = globalThis.fetch;

interface GeminiBody {
  error?: {
    status?: string;
    details?: { violations?: { quotaId?: string; quotaValue?: string }[]; retryDelay?: string }[];
  };
  promptFeedback?: { blockReason?: string };
  candidates?: { finishReason?: string; content?: { parts?: { text?: string }[] } }[];
  modelVersion?: string;
}

function classify(status: number, b: GeminiBody, stage: Call["stage"]): Omit<Call, "stage" | "ms"> {
  const out = { http: status, model: b.modelVersion };
  if (status === 429) {
    const v = b.error?.details?.flatMap((d) => d.violations ?? [])[0];
    const retryDelay = b.error?.details?.find((d) => d.retryDelay)?.retryDelay;
    const id = v?.quotaId ?? "";
    const cause = /PerDay/i.test(id) ? "每日額度滿" : /PerMinute/i.test(id) ? "每分鐘額度滿" : "額度滿（未註明種類）";
    return { ...out, cause, quotaId: v?.quotaId, quotaValue: v?.quotaValue, retryDelay };
  }
  if (status >= 500) return { ...out, cause: `Google 過載或故障（${b.error?.status ?? status}）` };
  if (status >= 400) return { ...out, cause: `金鑰、模型或請求錯誤（${b.error?.status ?? status}）` };
  if (stage === "embed") return { ...out, cause: "成功" };
  if (b.promptFeedback?.blockReason) return { ...out, cause: `內容被擋（${b.promptFeedback.blockReason}）` };
  const text = b.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("");
  if (!text) return { ...out, cause: `空回應（${b.candidates?.[0]?.finishReason ?? "無 finishReason"}）` };
  return { ...out, cause: "成功" };
}

globalThis.fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  if (!url.includes("generativelanguage.googleapis.com")) return realFetch(input, init);
  const raw = String(init?.body);
  const stage: Call["stage"] = url.includes(":embedContent")
    ? "embed"
    : raw.includes('"inlineData"')
      ? "ocr"
      : raw.includes('"elder_actions"')
        ? "judge"
        : "extract";
  const started = Date.now();
  try {
    const res = await realFetch(input, init);
    const body = (await res.clone().json().catch(() => ({}))) as GeminiBody;
    calls.push({ stage, ms: Date.now() - started, ...classify(res.status, body, stage) });
    return res;
  } catch (e) {
    const name = e instanceof Error ? e.name : "unknown";
    calls.push({ stage, ms: Date.now() - started, cause: name === "TimeoutError" ? "逾時" : `連線失敗（${name}）` });
    throw e;
  }
};

const runs: Run[] = [];

async function once(input: Run["input"], imageDataUrl: string) {
  calls = [];
  const started = Date.now();
  const at = new Date().toLocaleString("sv-SE", { timeZone: "Asia/Taipei" });
  let ok = true;
  let error: string | undefined;
  try {
    await analyze(input === "text" ? { text: TEXT } : { text: "", imageDataUrl }, () => {});
  } catch (e) {
    ok = false;
    error = e instanceof Error ? `${e.name}: ${e.message.slice(0, 80)}` : "unknown";
  }
  const extracts = calls.filter((c) => c.stage === "extract");
  const run: Run = {
    at, input, ok, error, ms: Date.now() - started, calls,
    featuresSkipped: extracts.length > 0 && !extracts.some((c) => c.cause === "成功"),
  };
  runs.push(run);
  console.log(`${at.slice(11)} ${input.padEnd(5)} ${ok ? "成功" : "失敗"} ${(run.ms / 1000).toFixed(1)}s`);
  for (const c of calls) {
    const quota = c.quotaId ? ` ${c.quotaId}＝${c.quotaValue ?? "?"}，${c.retryDelay ?? "?"} 後可重試` : "";
    console.log(`    ${c.stage.padEnd(7)} ${String(c.http ?? "-").padEnd(3)} ${(c.ms / 1000).toFixed(1).padStart(5)}s ${c.cause}${quota}${c.model ? `（${c.model}）` : ""}`);
  }
}

function report(): string {
  const all = runs.flatMap((r) => r.calls.map((c) => ({ ...c, input: r.input })));
  const causes = [...new Set(all.map((c) => c.cause))];
  const n = (input: string, cause: string) => all.filter((c) => c.input === input && c.cause === cause).length;
  const line = (input: Run["input"]) => {
    const rs = runs.filter((r) => r.input === input);
    return `| ${input === "text" ? "文字" : "截圖"} | ${rs.length} | ${rs.filter((r) => r.ok).length} | ${rs.filter((r) => !r.ok).length} | ${rs.filter((r) => r.ok && r.featuresSkipped).length} |`;
  };
  return `# Gemini 呼叫診斷 ${runs[0]?.at ?? ""}

| 輸入 | 判讀次數 | 成功 | 失敗 | 成功但略過特徵抽取 |
|---|---|---|---|---|
${line("text")}
${line("image")}

## 每次 Gemini 呼叫的結果（含重試）

| 結果 | 文字 | 截圖 |
|---|---|---|
${causes.map((c) => `| ${c} | ${n("text", c)} | ${n("image", c)} |`).join("\n")}

## 逐次紀錄

| 時間 | 輸入 | 結果 | 總秒數 | 呼叫經過 |
|---|---|---|---|---|
${runs.map((r) => `| ${r.at} | ${r.input === "text" ? "文字" : "截圖"} | ${r.ok ? "成功" : "失敗"} | ${(r.ms / 1000).toFixed(1)} | ${r.calls.map((c) => `${c.stage} ${c.http ?? "-"} ${(c.ms / 1000).toFixed(1)}s ${c.cause}${c.quotaId ? `［${c.quotaId}＝${c.quotaValue}］` : ""}`).join("<br>")} |`).join("\n")}
`;
}

test("文字與截圖對照實測", async () => {
  const image = `data:image/png;base64,${readFileSync(IMAGE).toString("base64")}`;
  const inputs = (["text", "image"] as const).filter((m) => !MODE || m === MODE);
  for (let i = 0; i < ROUNDS; i++) {
    for (const input of inputs) {
      if (runs.length > 0) await new Promise((r) => setTimeout(r, GAP_MS));
      await once(input, image);
    }
  }
});

// 放在 afterAll：中途失敗也留下已經測到的部分
afterAll(() => {
  if (runs.length === 0) return;
  mkdirSync("docs/diagnose", { recursive: true });
  const file = `docs/diagnose/${runs[0].at.replace(" ", "-").replaceAll(":", "")}.md`;
  writeFileSync(file, report(), "utf8");
  console.log(`\n報告：${file}`);
});
