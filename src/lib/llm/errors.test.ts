import { describe, expect, it } from "vitest";
import { httpFailCode, isConfigError, isRetryable, reasonOf } from "./errors";

describe("httpFailCode", () => {
  it("429 依額度代號分成每日與每分鐘", () => {
    expect(httpFailCode(429, "GenerateRequestsPerDayPerProjectPerModel-FreeTier")).toBe("quota_day");
    expect(httpFailCode(429, "GenerateRequestsPerMinutePerProjectPerModel-FreeTier")).toBe("quota_minute");
    expect(httpFailCode(429, "PerMinute … PerDay")).toBe("quota_day");
    expect(httpFailCode(429, "")).toBe("http_429");
  });

  it("其他狀態碼只留數字，不夾帶內文", () => {
    expect(httpFailCode(503, "使用者的訊息 PerDay")).toBe("http_503");
  });
});

describe("錯誤分類", () => {
  it("金鑰或模型設定錯誤", () => {
    for (const c of ["http_400", "http_401", "http_403", "http_404"] as const) expect(isConfigError(c)).toBe(true);
    for (const c of ["http_429", "http_503", "timeout", "empty"] as const) expect(isConfigError(c)).toBe(false);
  });

  it("只有短暫的問題才對同一個模型重試", () => {
    for (const c of ["http_429", "quota_minute", "http_500", "http_503", "network"] as const) expect(isRetryable(c)).toBe(true);
    for (const c of ["quota_day", "timeout", "empty", "http_400", "http_404"] as const) expect(isRetryable(c)).toBe(false);
  });

  it("全部模型都是每日額度滿才說額度滿，混合原因一律說忙碌", () => {
    expect(reasonOf(["quota_day", "quota_day"])).toBe("quota");
    expect(reasonOf(["quota_day", "http_503"])).toBe("busy");
    expect(reasonOf(["http_403", "http_403"])).toBe("config");
    expect(reasonOf(["empty", "empty"])).toBe("empty");
    expect(reasonOf([])).toBe("busy");
  });
});
