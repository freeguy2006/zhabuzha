import * as Sentry from "@sentry/nextjs";
import { after } from "next/server";
import { z } from "zod";
import { ImageUnavailableError, analyze } from "@/lib/analyze/pipeline";
import { chatContextOf } from "@/lib/chat-context";
import { limits } from "@/lib/config";
import { db } from "@/lib/db";
import { t } from "@/lib/i18n/zh-TW";
import { configFailures, failureSummary, LlmUnavailableError, newTrace } from "@/lib/llm";
import { saveReport } from "@/lib/report/save";
import { signChatToken } from "@/lib/security/chat-token";
import { chatTokenKey, clientIp, hashIp, hashUser, takeRateLimit, verifyTurnstile } from "@/lib/security/guard";
import { currentUserId } from "@/lib/supabase/server";
import type { AnalyzeEvent, ErrorCode } from "@/lib/types";

export const maxDuration = 60;

const bodySchema = z
  .object({
    text: z.string().max(limits.textMaxChars).default(""),
    image: z
      .string()
      .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/)
      .optional(),
    turnstileToken: z.string().min(1).max(4096),
  })
  .refine((b) => b.text.trim().length > 0 || b.image, { message: "empty" });

const MESSAGES: Record<ErrorCode, string> = {
  invalid_input: t.server.invalid_input,
  turnstile_failed: t.server.turnstile_failed,
  rate_limited: t.server.rate_limited(limits.analyzePerDay) + t.server.rateLimitedLoginHint(limits.analyzePerDayUser),
  image_unavailable: t.server.image_unavailable,
  ai_unavailable: t.server.ai_unavailable,
  ai_quota: t.server.ai_quota,
  ai_empty: t.server.ai_empty,
  internal: t.server.internal,
};

const AI_ERROR_CODE = { busy: "ai_unavailable", quota: "ai_quota", empty: "ai_empty", config: "internal" } as const;

function recordStats(row: Record<string, unknown>) {
  after(async () => {
    await db().from("usage_stats").insert(row);
  });
}

export async function POST(request: Request) {
  const started = Date.now();
  // 登入狀態要在回應開始串流前讀（過期時會換新 cookie，必須趕在回應標頭送出前）
  const userId = await currentUserId();
  const json = await request.json().catch(() => null);
  const parsed = bodySchema.safeParse(json);
  const encoder = new TextEncoder();
  const trace = newTrace(limits.analyzeBudgetMs, started);
  let kind: "text" | "image" | "mixed" = "text";

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: AnalyzeEvent) => controller.enqueue(encoder.encode(`${JSON.stringify(e)}\n`));
      const fail = (code: ErrorCode) => {
        const message =
          code === "rate_limited" && userId ? t.server.rate_limited(limits.analyzePerDayUser) : MESSAGES[code];
        send({ type: "error", code, message });
        recordStats({
          input_kind: kind,
          error_code: code,
          ai_failures: failureSummary(trace),
          outcome: code === "rate_limited" ? "rate_limited" : code === "invalid_input" ? "invalid" : "error",
          latency_ms: Date.now() - started,
        });
      };

      try {
        if (!parsed.success) return fail("invalid_input");
        const { text, image, turnstileToken } = parsed.data;
        kind = image ? (text.trim() ? "mixed" : "image") : "text";
        if (image && Buffer.byteLength(image.split(",")[1] ?? "", "base64") > limits.imageMaxBytes) {
          return fail("invalid_input");
        }

        send({ type: "progress", step: "verify" });
        const ip = clientIp(request.headers);
        if (!(await verifyTurnstile(turnstileToken, ip))) return fail("turnstile_failed");
        const rl = userId
          ? await takeRateLimit("analyze", hashUser(userId), limits.analyzePerDayUser)
          : await takeRateLimit("analyze", hashIp(ip), limits.analyzePerDay);
        if (!rl.allowed) return fail("rate_limited");

        const { report, inputKind } = await analyze(
          { text, imageDataUrl: image },
          (step) => send({ type: "progress", step }),
          trace,
        );
        const saved = userId ? await saveReport(userId, report, inputKind) : false;
        const chatToken = signChatToken(chatTokenKey(), chatContextOf(report));
        send({ type: "result", report: { ...report, chatToken, saved } });
        recordStats({
          input_kind: inputKind,
          outcome: "ok",
          risk_level: report.level,
          risk_score: report.score,
          scam_type: report.scamType,
          provider: report.provider,
          ai_model: trace.model ?? null,
          ai_failures: failureSummary(trace),
          latency_ms: Date.now() - started,
        });
      } catch (e) {
        if (e instanceof ImageUnavailableError) fail("image_unavailable");
        else if (e instanceof LlmUnavailableError) fail(AI_ERROR_CODE[e.reason]);
        else {
          // 不記錄訊息內容，只記錯誤類型
          const name = e instanceof Error ? e.name : "unknown";
          console.error("analyze failed:", name);
          Sentry.captureException(new Error(`analyze failed: ${name}`));
          fail("internal");
        }
      } finally {
        // 只有模型名稱與錯誤代碼，不含訊息內容
        const failures = failureSummary(trace);
        if (failures) console.warn("gemini failures:", failures);
        for (const c of configFailures(trace)) Sentry.captureException(new Error(`Gemini config error: ${c}`));
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
}
