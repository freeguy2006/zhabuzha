import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LlmInvalidOutputError, LlmUnavailableError, type LlmFailCode } from "./errors";
import { configFailures, failureSummary, newTrace, withFailover } from "./failover";

const MODELS = ["main", "backup"];
const OPTS = { timeoutMs: 15_000 };

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

// 依序回應：「ok」成功，其餘為失敗代碼
function script(replies: Record<string, (LlmFailCode | "ok")[]>) {
  const calls: string[] = [];
  const call = async (model: string) => {
    calls.push(model);
    const r = replies[model].shift() ?? "ok";
    if (r !== "ok") throw new LlmUnavailableError(r);
    return model;
  };
  return { calls, call };
}
async function settle<T>(p: Promise<T>) {
  const out = p.then((value) => ({ value, error: undefined }), (error: LlmUnavailableError) => ({ value: undefined, error }));
  await vi.runAllTimersAsync();
  return out;
}

describe("withFailover", () => {
  it("主要模型正常時不碰備用模型", async () => {
    const s = script({ main: ["ok"], backup: [] });
    expect((await settle(withFailover(MODELS, newTrace(55_000), OPTS, s.call))).value).toBe("main");
    expect(s.calls).toEqual(["main"]);
  });

  it("主要模型過載時立刻換備用，下一步直接從備用開始", async () => {
    const trace = newTrace(55_000);
    const s = script({ main: ["http_503"], backup: [] });
    expect((await settle(withFailover(MODELS, trace, OPTS, s.call))).value).toBe("backup");
    await settle(withFailover(MODELS, trace, OPTS, s.call));
    expect(s.calls).toEqual(["main", "backup", "backup"]);
    expect(failureSummary(trace)).toBe("main:http_503");
  });

  it("兩個都過載時各試三次，最後說忙碌", async () => {
    const s = script({ main: ["http_503", "http_503", "http_503"], backup: ["http_503", "http_503", "http_503"] });
    const trace = newTrace(55_000);
    expect((await settle(withFailover(MODELS, trace, OPTS, s.call))).error?.reason).toBe("busy");
    expect(s.calls).toHaveLength(6);
    expect(failureSummary(trace)).toBe("main:http_503x3 backup:http_503x3");
  });

  it("每日額度滿、逾時不對同一個模型重試", async () => {
    const s = script({ main: ["quota_day"], backup: ["timeout"] });
    expect((await settle(withFailover(MODELS, newTrace(55_000), OPTS, s.call))).error?.reason).toBe("busy");
    expect(s.calls).toEqual(["main", "backup"]);
  });

  it("備用救回來時，主要模型的設定錯誤仍留下紀錄", async () => {
    const trace = newTrace(55_000);
    const s = script({ main: ["http_404"], backup: ["ok"] });
    await settle(withFailover(MODELS, trace, OPTS, s.call));
    expect(configFailures(trace)).toEqual(["main http_404"]);
  });

  it("時間預算不足時不送出，逾時上限不超過剩餘時間", async () => {
    const none = script({ main: [], backup: [] });
    const r = await settle(withFailover(MODELS, newTrace(20_000), { ...OPTS, reserveMs: 19_000 }, none.call));
    expect(r.error?.code).toBe("no_time");
    expect(none.calls).toEqual([]);
    const seen: number[] = [];
    await settle(withFailover(MODELS, newTrace(10_000), OPTS, async (_, ms) => seen.push(ms)));
    expect(seen).toEqual([10_000]);
  });

  it("不是連線問題的錯誤直接往外丟", async () => {
    const r = await settle(
      withFailover(MODELS, newTrace(55_000), OPTS, async () => {
        throw new LlmInvalidOutputError("x");
      }),
    );
    expect(r.error).toBeInstanceOf(LlmInvalidOutputError);
  });
});
