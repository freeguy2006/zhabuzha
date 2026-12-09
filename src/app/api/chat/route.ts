import * as Sentry from "@sentry/nextjs";
import { z } from "zod";
import { CHAT_SYSTEM } from "@/lib/analyze/prompts";
import { limits } from "@/lib/config";
import { t } from "@/lib/i18n/zh-TW";
import { callText, LlmUnavailableError } from "@/lib/llm";
import { clientIp, hashIp, takeRateLimit } from "@/lib/security/guard";

export const maxDuration = 30;

// 追問：前文（原訊息、報告、對話）只存在使用者瀏覽器，每次一起送來；伺服器不保存
const bodySchema = z.object({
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
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: t.server.chatBadRequest }, { status: 400 });
  const { context, history, question } = parsed.data;

  const asked = history.filter((m) => m.role === "user").length;
  if (asked >= limits.chatPerReport) {
    return Response.json({ error: t.server.chatPerReport(limits.chatPerReport) }, { status: 429 });
  }
  const rl = await takeRateLimit("chat", hashIp(clientIp(request.headers)), limits.chatPerDay);
  if (!rl.allowed) {
    return Response.json({ error: t.server.chatDaily }, { status: 429 });
  }

  const contextText = `【判讀報告】等級：${context.level}；類型：${context.scamType}；結論：${context.verdict}
理由：${context.reasons.join("；")}

<message>
${context.message}
</message>`;

  try {
    const { text } = await callText(CHAT_SYSTEM, [
      { role: "user", content: contextText },
      { role: "assistant", content: "好的，我已了解這份判讀報告，請問有什麼想進一步了解的？" },
      ...history,
      { role: "user", content: question },
    ]);
    return Response.json({ answer: text.trim(), remaining: limits.chatPerReport - asked - 1 });
  } catch (e) {
    if (e instanceof LlmUnavailableError) {
      return Response.json({ error: t.server.chatBusy }, { status: 503 });
    }
    const name = e instanceof Error ? e.name : "unknown";
    console.error("chat failed:", name);
    Sentry.captureException(new Error(`chat failed: ${name}`));
    return Response.json({ error: t.server.internal }, { status: 500 });
  }
}
