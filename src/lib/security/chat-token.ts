// 追問憑證：判讀成功（已通過 Turnstile 與每日次數）時由伺服器簽發，綁定這份報告的摘要與到期時間。
// /api/chat 只接受帶有效憑證的請求，避免被當成可任意下指令的免費 AI 代理。純函式，有單元測試。
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { ChatContext } from "@/lib/chat-context";

export const CHAT_TOKEN_TTL_S = 12 * 60 * 60;

function digest(ctx: ChatContext): string {
  // 用固定順序的陣列，不受物件欄位順序影響
  return createHash("sha256")
    .update(JSON.stringify([ctx.message, ctx.verdict, ctx.level, ctx.scamType, ctx.reasons]))
    .digest("base64url");
}

function mac(key: Buffer, exp: number, d: string): string {
  return createHmac("sha256", key).update(`${exp}.${d}`).digest("base64url");
}

export function signChatToken(key: Buffer, ctx: ChatContext, now = Date.now()): string {
  const exp = Math.floor(now / 1000) + CHAT_TOKEN_TTL_S;
  return `${exp}.${mac(key, exp, digest(ctx))}`;
}

export function verifyChatToken(key: Buffer, token: string, ctx: ChatContext, now = Date.now()): boolean {
  const m = /^(\d{1,12})\.([A-Za-z0-9_-]{43})$/.exec(token);
  if (!m) return false;
  const exp = Number(m[1]);
  if (exp * 1000 < now) return false;
  const expected = Buffer.from(mac(key, exp, digest(ctx)));
  const got = Buffer.from(m[2]);
  return expected.length === got.length && timingSafeEqual(expected, got);
}
