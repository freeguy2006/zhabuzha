import "server-only";
import { createHmac } from "node:crypto";
import { env } from "@/lib/config";
import { db } from "@/lib/db";

// 取得用戶端 IP（Vercel 會設定 x-forwarded-for / x-real-ip）
export function clientIp(headers: Headers): string {
  const fwd = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return fwd || headers.get("x-real-ip") || "unknown";
}

// IP 一律加鹽 HMAC 後才使用；資料庫裡看不到原始 IP
export function hashIp(ip: string): string {
  return createHmac("sha256", env.ipSalt()).update(ip).digest("base64url").slice(0, 32);
}

export async function verifyTurnstile(token: string | undefined, ip: string): Promise<boolean> {
  if (!token) return false;
  const secret = env.turnstileSecret(); // 正式環境缺金鑰會丟錯，不會默默放行
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ secret, response: token, remoteip: ip }),
      signal: AbortSignal.timeout(5000),
    });
    const data = (await res.json()) as { success?: boolean };
    return data.success === true;
  } catch {
    return false;
  }
}

export async function takeRateLimit(
  bucket: "analyze" | "chat",
  subjectHash: string,
  limit: number,
): Promise<{ allowed: boolean; count: number }> {
  const { data, error } = await db().rpc("increment_rate_limit", {
    p_bucket: bucket,
    p_subject: subjectHash,
    p_limit: limit,
  });
  if (error) throw new Error(`rate limit 失敗：${error.message}`);
  const row = (Array.isArray(data) ? data[0] : data) as { allowed: boolean; current_count: number };
  return { allowed: row.allowed, count: row.current_count };
}
