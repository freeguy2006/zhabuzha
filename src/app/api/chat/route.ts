import * as Sentry from "@sentry/nextjs";
import { z } from "zod";
import { CHAT_SYSTEM, wrapMessage } from "@/lib/analyze/prompts";
import { limits } from "@/lib/config";
import { t } from "@/lib/i18n/zh-TW";
import { createHash } from "node:crypto";
import { callText, configFailures, failureSummary, LlmUnavailableError, newTrace } from "@/lib/llm";
import { verifyChatToken } from "@/lib/security/chat-token";
import { chatTokenKey, clientIp, hashIp, hashUser, takeRateLimit } from "@/lib/security/guard";
import { currentUserId } from "@/lib/supabase/server";

export const maxDuration = 30;

// 追問：前文（原訊息、報告、對話）只存在使用者瀏覽器，每次一起送來；伺服器不保存。
// 前文必須附上判讀時簽發的追問憑證（綁定報告摘要），不能自己編一段前文來用。
const bodySchema = z.object({
  token: z.string().max(200),
  context: z.object({
    message: z.string().max(limits.textMaxChars * 2),
    verdict: z.string().max(200),
    level: z.enum(["high", "caution", "low", "unknown"]),
    scamType: z.string().max(40),
    reasons: z.array(z.string().max(300)).max(4),
  }),
  history: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(2000) }))
    .max(limits.chatPerReport * 2),
  question: z.string().trim().min(1).max(300),
});

export async function POST(request: Request) {
  const trace = newTrace(limits.chatBudgetMs);
  const userId = await currentUserId();
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: t.server.chatBadRequest }, { status: 400 });
  const { token, context, history, question } = parsed.data;
  if (!verifyChatToken(chatTokenKey(), token, context)) {
    return Response.json({ error: t.server.chatExpired }, { status: 403 });
  }

  // 每份報告的題數由伺服器計（以憑證區分），不靠前端送來的對話長度
  const reportKey = `report:${createHash("sha256").update(token).digest("base64url").slice(0, 32)}`;
  const perReport = await takeRateLimit("chat", reportKey, limits.chatPerReport);
  if (!perReport.allowed) {
    return Response.json({ error: t.server.chatPerReport(limits.chatPerReport) }, { status: 429 });
  }
  const rl = userId
    ? await takeRateLimit("chat", hashUser(userId), limits.chatPerDayUser)
    : await takeRateLimit("chat", hashIp(clientIp(request.headers)), limits.chatPerDay);
  if (!rl.allowed) {
    return Response.json({ error: t.server.chatDaily }, { status: 429 });
  }

  const contextText = `【判讀報告】等級：${context.level}；類型：${context.scamType}；結論：${context.verdict}
理由：${context.reasons.join("；")}

${wrapMessage(context.message)}`;

  try {
    const { text } = await callText(CHAT_SYSTEM, [
      { role: "user", content: contextText },
      { role: "assistant", content: "好的，我已了解這份判讀報告，請問有什麼想進一步了解的？" },
      ...history,
      { role: "user", content: question },
    ], trace);
    return Response.json({ answer: text.trim(), remaining: Math.max(0, limits.chatPerReport - perReport.count) });
  } catch (e) {
    if (e instanceof LlmUnavailableError) {
      return Response.json({ error: e.reason === "quota" ? t.server.ai_quota : t.server.chatBusy }, { status: 503 });
    }
    const name = e instanceof Error ? e.name : "unknown";
    console.error("chat failed:", name);
    Sentry.captureException(new Error(`chat failed: ${name}`));
    return Response.json({ error: t.server.internal }, { status: 500 });
  } finally {
    // 只有模型名稱與錯誤代碼，不含訊息內容
    const failures = failureSummary(trace);
    if (failures) console.warn("gemini failures:", failures);
    for (const c of configFailures(trace)) Sentry.captureException(new Error(`Gemini config error: ${c}`));
  }
}
