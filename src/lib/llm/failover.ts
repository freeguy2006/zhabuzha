import { isConfigError, isRetryable, LlmUnavailableError, reasonOf, type LlmFailCode } from "./errors";

// 主要模型失敗時換備用模型（純邏輯，不碰網路，方便單元測試）

// 一次判讀（或一次追問）共用一份：時間預算、目前好用的模型、失敗紀錄
export interface LlmTrace {
  deadline: number; // 毫秒時間戳，超過就不再送出新的呼叫
  model?: string; // 最近一次成功的模型；下一步優先用它，不再從塞車的模型試起
  failures: { model: string; code: LlmFailCode }[];
}

export function newTrace(budgetMs: number, startedAt = Date.now()): LlmTrace {
  return { deadline: startedAt + budgetMs, failures: [] };
}

// 每一輪把還能用的模型各試一次；全部失敗才等一下再試下一輪
const ROUND_WAITS_MS = [1000, 3000];
const MIN_CALL_MS = 2000; // 剩不到 2 秒就不送了

export async function withFailover<T>(
  models: string[],
  trace: LlmTrace,
  opts: { timeoutMs: number; reserveMs?: number }, // reserveMs：留給後面步驟的時間
  call: (model: string, timeoutMs: number) => Promise<T>,
): Promise<T> {
  const remaining = () => trace.deadline - (opts.reserveMs ?? 0) - Date.now();
  const last = new Map<string, LlmFailCode>();
  let alive = [...new Set(models)].sort((a, b) => Number(b === trace.model) - Number(a === trace.model));

  for (let round = 0; round <= ROUND_WAITS_MS.length && alive.length > 0; round++) {
    if (round > 0) {
      const wait = ROUND_WAITS_MS[round - 1];
      if (remaining() < wait + MIN_CALL_MS) break;
      await new Promise((r) => setTimeout(r, wait));
    }
    for (const model of [...alive]) {
      const timeoutMs = Math.min(opts.timeoutMs, remaining());
      if (timeoutMs < MIN_CALL_MS) break;
      try {
        const result = await call(model, timeoutMs);
        trace.model = model;
        return result;
      } catch (e) {
        if (!(e instanceof LlmUnavailableError)) throw e;
        trace.failures.push({ model, code: e.code });
        last.set(model, e.code);
        if (!isRetryable(e.code)) alive = alive.filter((m) => m !== model);
      }
    }
  }
  const codes = [...last.values()];
  throw new LlmUnavailableError(codes.at(-1) ?? "no_time", reasonOf(codes));
}

// 統計用摘要，例如「gemini-flash-lite-latest:http_503x2 gemini-3.1-flash-lite:timeout」；沒有失敗時為 null
export function failureSummary(trace: LlmTrace): string | null {
  const counts = new Map<string, number>();
  for (const f of trace.failures) {
    const key = `${f.model}:${f.code}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts].map(([k, n]) => (n > 1 ? `${k}x${n}` : k)).join(" ") || null;
}

// 金鑰或模型設定錯誤：就算備用模型救回來也要讓開發者知道
export function configFailures(trace: LlmTrace): string[] {
  return [...new Set(trace.failures.filter((f) => isConfigError(f.code)).map((f) => `${f.model} ${f.code}`))];
}
