import { describe, expect, it } from "vitest";
import { maskPII } from "./pii";

describe("maskPII", () => {
  it("遮蔽手機、市話、身分證、Email、帳號", () => {
    const s = "王先生 0912-345-678，市話 (02)2345-6789，身分證 A123456789，信箱 abc@test.com，帳號 12345678901234";
    const m = maskPII(s);
    expect(m).not.toMatch(/0912|2345-6789|A123456789|abc@test\.com|12345678901234/);
    expect(m).toContain("[手機號碼]");
    expect(m).toContain("[身分證字號]");
    expect(m).toContain("[Email]");
  });

  it("遮蔽 +886 格式手機", () => {
    expect(maskPII("聯絡 +886 912 345 678")).toContain("[手機號碼]");
  });

  it("遮蔽國外號碼與 +886 市話，保留 +165 讓判讀看得到冒用", () => {
    const m = maskPII("請回撥 +63 917 123 4567 或 +886-2-2745-8080，來電顯示 +165");
    expect(m).not.toMatch(/917|2745/);
    expect(m).toContain("[電話號碼]");
    expect(m).toContain("+165");
  });

  it("保留官方服務號碼與網址", () => {
    const m = maskPII("請撥 165 或台電 1911 查證，網址 https://mvdis.pstdcon.top/");
    expect(m).toContain("165");
    expect(m).toContain("1911");
    expect(m).toContain("mvdis.pstdcon.top");
  });

  it("金額不會被誤遮", () => {
    expect(maskPII("罰款 NT$1,200 元")).toContain("1,200");
  });
});
