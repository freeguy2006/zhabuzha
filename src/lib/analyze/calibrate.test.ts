import { describe, expect, it } from "vitest";
import type { UrlCheck } from "@/lib/types";
import { calibrate, findInMessage, levelFromScore } from "./calibrate";
import type { JudgeOutput } from "./schemas";

const base: JudgeOutput = {
  level: "low",
  score: 20,
  scam_type: "非詐騙",
  verdict: "這是一定安全的訊息",
  reasons: [{ text: "語氣正常", quote: "明天見" }],
  advice: ["不需要特別處理"],
  elder_summary: "看起來沒問題",
  elder_actions: ["正常回覆"],
};

const url = (over: Partial<UrlCheck>): UrlCheck => ({
  url: "x.top",
  host: "x.top",
  registrable: "x.top",
  blacklisted: false,
  flags: [],
  ...over,
});

describe("findInMessage", () => {
  it("逐字命中", () => {
    expect(findInMessage("請於今日內繳納罰款", "今日內繳納")).toBe("今日內繳納");
  });
  it("忽略空白差異並回傳原文片段", () => {
    expect(findInMessage("請於 今日內\n繳納罰款", "今日內繳納")).toBe("今日內\n繳納");
  });
  it("改寫過的句子不採用", () => {
    expect(findInMessage("請於今日內繳納罰款", "要求立刻繳錢")).toBeNull();
  });
});

describe("calibrate", () => {
  it("正常訊息：保持大致安全、移除「一定安全」、補上 165 建議", () => {
    const r = calibrate(base, { message: "好啊，明天見！", urlChecks: [] });
    expect(r.level).toBe("low");
    expect(r.verdict).not.toContain("一定安全");
    expect(r.advice.some((a) => a.includes("165"))).toBe(true);
    expect(r.quotes).toEqual(["明天見"]);
  });

  it("命中 165 黑名單：至少 95 分高風險", () => {
    const r = calibrate(base, {
      message: "請到 bbhhshf.cc 領取",
      urlChecks: [url({ host: "bbhhshf.cc", blacklisted: true })],
    });
    expect(r.level).toBe("high");
    expect(r.score).toBeGreaterThanOrEqual(95);
    expect(r.scamType).toBe("其他詐騙");
    expect(r.adjustments[0]).toContain("165");
  });

  it("冒名網址：至少 85 分", () => {
    const r = calibrate(base, {
      message: "監理站通知 mvdis.pstdcon.top",
      urlChecks: [url({ host: "mvdis.pstdcon.top", flags: ["impersonation"] })],
    });
    expect(r.score).toBeGreaterThanOrEqual(85);
    expect(r.level).toBe("high");
  });

  it("新網域：加分且至少要小心", () => {
    const r = calibrate(base, {
      message: "看看這個 abc.top",
      urlChecks: [url({ registrable: "abc.top", flags: ["new_domain"], domainAgeDays: 3 })],
    });
    expect(r.level).not.toBe("low");
    expect(r.adjustments.join()).toContain("3 天");
  });

  it("內容太少：無法判斷", () => {
    const r = calibrate({ ...base, level: "high", score: 90 }, { message: "嗨", urlChecks: [] });
    expect(r.level).toBe("unknown");
  });

  it("AI 說無法判斷且沒有規則命中：維持無法判斷、分數 50", () => {
    const r = calibrate(
      { ...base, level: "unknown", score: 10, scam_type: "無法判斷" },
      { message: "這是一段看不出用途的文字內容", urlChecks: [] },
    );
    expect(r.level).toBe("unknown");
    expect(r.score).toBe(50);
  });

  it("等級由分數決定", () => {
    expect([levelFromScore(70), levelFromScore(69), levelFromScore(39)]).toEqual(["high", "caution", "low"]);
  });
});
