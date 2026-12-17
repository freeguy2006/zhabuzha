import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { limits, models } from "@/lib/config";
import type { AnalyzeEvent } from "@/lib/types";

// 模擬：跑真正的 /api/analyze（POST），只把對外連線換成假的，看每一種 Gemini 錯誤
// 最後讓使用者看到哪一句話、統計記成什麼、總共花多久。不連網、不寫正式資料庫、不耗額度。

vi.mock("next/server", () => ({ after: (fn: () => unknown) => void fn() }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ currentUserId: async () => null }));

type Fault = "429day" | "429minute" | "503" | "400" | "403" | "404" | "timeout" | "empty";
type Stage = "ocr" | "extract" | "judge";
interface Scenario {
  name: string;
  input: "text" | "image";
  main?: Fault; // 主要模型的錯誤
  backup?: Fault; // 備用模型的錯誤；沒寫就是正常
  stages?: Stage[]; // 哪些步驟會出錯，沒寫就是全部
  expect: string; // 預期的錯誤代碼，成功為 "ok"
}

const ALL: Stage[] = ["ocr", "extract", "judge"];
const both = (f: Fault) => ({ main: f, backup: f });
const SCENARIOS: Scenario[] = [
  { name: "正常", input: "text", expect: "ok" },
  { name: "正常", input: "image", expect: "ok" },
  // 只有主要模型出問題：備用要接得住
  { name: "主要 503 過載", input: "text", main: "503", expect: "ok" },
  { name: "主要 503 過載", input: "image", main: "503", expect: "ok" },
  { name: "主要逾時", input: "text", main: "timeout", expect: "ok" },
  { name: "主要逾時", input: "image", main: "timeout", expect: "ok" },
  { name: "主要今日額度滿", input: "text", main: "429day", expect: "ok" },
  { name: "主要今日額度滿", input: "image", main: "429day", expect: "ok" },
  { name: "主要模型下架 404", input: "text", main: "404", expect: "ok" },
  { name: "主要 503 只在最終判讀", input: "text", main: "503", stages: ["judge"], expect: "ok" },
  // 兩個都出問題：提示要說對原因
  { name: "兩個都 503", input: "text", ...both("503"), expect: "ai_unavailable" },
  { name: "兩個都 503", input: "image", ...both("503"), expect: "ai_unavailable" },
  { name: "兩個都逾時", input: "text", ...both("timeout"), expect: "ai_unavailable" },
  { name: "兩個都逾時", input: "image", ...both("timeout"), expect: "ai_unavailable" },
  { name: "兩個都今日額度滿", input: "text", ...both("429day"), expect: "ai_quota" },
  { name: "兩個都今日額度滿", input: "image", ...both("429day"), expect: "ai_quota" },
  { name: "兩個都每分鐘額度滿", input: "text", ...both("429minute"), expect: "ai_unavailable" },
  { name: "主要額度滿、備用 503", input: "text", main: "429day", backup: "503", expect: "ai_unavailable" },
  { name: "兩個都回空內容", input: "text", ...both("empty"), expect: "ai_empty" },
  { name: "兩個都回空內容", input: "image", ...both("empty"), expect: "image_unavailable" },
  { name: "金鑰無效 403", input: "text", ...both("403"), expect: "internal" },
  { name: "請求格式錯 400", input: "text", ...both("400"), expect: "internal" },
  { name: "兩個都 503，只在特徵抽取", input: "text", ...both("503"), stages: ["extract"], expect: "ok" },
  { name: "兩個都 503，只在最終判讀", input: "image", ...both("503"), stages: ["judge"], expect: "ai_unavailable" },
];

const FAIL_MS = 1500; // 假設每次失敗回應要 1.5 秒
const OK_MS = 1200;
const PIXEL = "data:image/png;base64,iVBORw0KGgo=";

const GOOD: Record<Stage, unknown> = {
  ocr: { transcript: "請立即轉帳到指定帳戶", image_description: "簡訊畫面" },
  extract: {
    claimed_identity: "", channel: "sms", requested_actions: ["transfer_money"], tone: ["urgency"],
    money_mentioned: true, suspicious_quotes: [], scam_category_guess: "無法判斷", summary: "要求轉帳",
  },
  judge: {
    level: "high", score: 90, scam_type: "其他詐騙", verdict: "很可能是詐騙", reasons: [],
    advice: ["不要轉帳"], elder_summary: "這是詐騙", elder_actions: ["不要轉帳"],
  },
};

const stats: Record<string, unknown>[] = [];
let calls: Stage[] = [];
let current: Scenario;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = input instanceof Request ? input.url : String(input);
  if (url.includes("challenges.cloudflare.com")) return json({ success: true });
  if (url.includes("/rpc/increment_rate_limit")) return json([{ allowed: true, current_count: 1 }]);
  if (url.includes("/rest/v1/usage_stats")) {
    stats.push(JSON.parse(String(init?.body)));
    return new Response(null, { status: 201 });
  }
  if (!url.includes(":generateContent")) throw new Error(`模擬時不該連到：${new URL(url).host}`);

  const raw = String(init?.body);
  const stage: Stage = raw.includes('"inlineData"') ? "ocr" : raw.includes('"elder_actions"') ? "judge" : "extract";
  calls.push(stage);
  const fault = url.includes(`/${models.backup}:`) ? current.backup : current.main;
  if (!fault || !(current.stages ?? ALL).includes(stage)) {
    await wait(OK_MS);
    return json({ candidates: [{ content: { parts: [{ text: JSON.stringify(GOOD[stage]) }] } }] });
  }
  if (fault === "timeout") {
    return new Promise((_, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("timeout", "TimeoutError")));
    });
  }
  await wait(FAIL_MS);
  if (fault === "empty") return json({ promptFeedback: { blockReason: "PROHIBITED_CONTENT" } });
  const quotaId = { "429day": "GenerateRequestsPerDay", "429minute": "GenerateRequestsPerMinute" }[fault as string];
  const status = Number.parseInt(fault);
  return json({ error: { code: status, details: quotaId ? [{ violations: [{ quotaId }] }] : [] } }, status);
}

beforeEach(() => {
  vi.stubEnv("GEMINI_API_KEY", "fake");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://fake.supabase.co");
  vi.stubEnv("SUPABASE_SECRET_KEY", "fake");
  vi.stubEnv("TURNSTILE_SECRET_KEY", "fake");
  vi.stubEnv("IP_HASH_SALT", "fake-salt");
  vi.stubGlobal("fetch", fakeFetch);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    const c = new AbortController();
    setTimeout(() => c.abort(), ms);
    return c.signal;
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  stats.length = 0;
  calls = [];
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const table: string[] = [];

test.each(SCENARIOS)("$input：$name → $expect", async (s) => {
  current = s;
  const { POST } = await import("@/app/api/analyze/route");
  const body = {
    text: s.input === "text" ? "請立即轉帳到指定帳戶" : "",
    image: s.input === "image" ? PIXEL : undefined,
    turnstileToken: "x",
  };
  const started = Date.now();
  const result: { output?: string } = {};
  const done = POST(new Request("https://fake.local/api/analyze", { method: "POST", body: JSON.stringify(body) }))
    .then((r) => r.text())
    .then((v) => {
      result.output = v;
    });
  while (result.output === undefined) await vi.advanceTimersByTimeAsync(100);
  await done;
  await vi.advanceTimersByTimeAsync(100);

  const final = JSON.parse(result.output.trim().split("\n").at(-1)!) as AnalyzeEvent;
  const code = final.type === "error" ? final.code : "ok";
  const count = ALL.map((st) => [st, calls.filter((c) => c === st).length] as const).filter(([, n]) => n > 0);
  const ms = Date.now() - started;
  const st = stats.at(-1);
  table.push(
    `${s.input.padEnd(5)} | ${code.padEnd(17)} | ${(ms / 1000).toFixed(1).padStart(5)}s | ` +
      `${count.map(([stage, n]) => `${stage}×${n}`).join(" ").padEnd(23)} | ${s.name}｜統計 ${st?.input_kind}/${st?.outcome} ${st?.ai_failures ?? "無失敗"}`,
  );
  if (s === SCENARIOS.at(-1)) {
    vi.useRealTimers();
    console.log(`\n輸入  | 使用者看到的代碼  | 總時間 | 呼叫次數（含重試）      | 模擬的錯誤｜寫進統計的內容\n${table.join("\n")}\n`);
  }
  expect(code).toBe(s.expect);
  expect(st?.input_kind).toBe(s.input); // 截圖失敗不可記成文字
  if (code !== "ok") expect(st?.error_code).toBe(code);
  expect(ms).toBeLessThan(limits.analyzeBudgetMs + 1000); // 不超過伺服器的 60 秒
});
