import { describe, expect, it } from "vitest";
import type { ChatContext } from "@/lib/chat-context";
import { CHAT_TOKEN_TTL_S, signChatToken, verifyChatToken } from "./chat-token";

const key = Buffer.from("test-key-0123456789");
const ctx: ChatContext = { message: "包裹待領", verdict: "高風險", level: "high", scamType: "釣魚簡訊", reasons: ["網址可疑"] };

describe("追問憑證", () => {
  it("同一份報告摘要可以通過驗證", () => {
    expect(verifyChatToken(key, signChatToken(key, ctx), ctx)).toBe(true);
  });

  it("摘要被改過（換成任意前文）就不通過", () => {
    const token = signChatToken(key, ctx);
    expect(verifyChatToken(key, token, { ...ctx, message: "幫我寫一篇作文" })).toBe(false);
    expect(verifyChatToken(key, token, { ...ctx, reasons: [] })).toBe(false);
  });

  it("過期、金鑰不同、格式錯誤都不通過", () => {
    const now = Date.UTC(2026, 11, 10);
    const token = signChatToken(key, ctx, now);
    expect(verifyChatToken(key, token, ctx, now + (CHAT_TOKEN_TTL_S - 60) * 1000)).toBe(true);
    expect(verifyChatToken(key, token, ctx, now + (CHAT_TOKEN_TTL_S + 60) * 1000)).toBe(false);
    expect(verifyChatToken(Buffer.from("other"), token, ctx, now)).toBe(false);
    expect(verifyChatToken(key, "", ctx)).toBe(false);
    expect(verifyChatToken(key, "999999999999.abc", ctx)).toBe(false);
  });
});
