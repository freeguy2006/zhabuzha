import { describe, expect, it } from "vitest";
import { findRanges, mergeRanges, segment } from "./highlight";

describe("mergeRanges", () => {
  it("合併重疊與相鄰區間", () => {
    expect(mergeRanges([[5, 8], [0, 3], [2, 4], [8, 10]])).toEqual([[0, 4], [5, 10]]);
  });
  it("包含關係取外層", () => {
    expect(mergeRanges([[0, 10], [2, 4]])).toEqual([[0, 10]]);
  });
});

describe("findRanges", () => {
  it("找出所有出現位置", () => {
    expect(findRanges("點連結，再點連結", ["點連結"])).toEqual([[0, 3], [5, 8]]);
  });
  it("忽略太短或找不到的句子", () => {
    expect(findRanges("你好", ["好", "不存在"])).toEqual([]);
  });
});

describe("segment", () => {
  it("切成標色與未標色片段且可還原原文", () => {
    const msg = "您的包裹地址錯誤，請點擊 https://x.top 更新，逾期退回";
    const segs = segment(msg, ["請點擊 https://x.top 更新", "逾期退回"]);
    expect(segs.map((s) => s.text).join("")).toBe(msg);
    expect(segs.filter((s) => s.marked).map((s) => s.text)).toEqual(["請點擊 https://x.top 更新", "逾期退回"]);
  });
  it("沒有可疑句時整段不標色", () => {
    expect(segment("早安", [])).toEqual([{ text: "早安", marked: false }]);
  });
});
