import { after } from "next/server";
import { z } from "zod";
import { ImageUnavailableError, analyze } from "@/lib/analyze/pipeline";
import { limits } from "@/lib/config";
import { db } from "@/lib/db";
import { LlmUnavailableError } from "@/lib/llm";
import { clientIp, hashIp, takeRateLimit, verifyTurnstile } from "@/lib/security/guard";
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
  invalid_input: "請貼上訊息文字、網址或截圖（截圖請小於 3MB）。",
  turnstile_failed: "人機驗證沒有通過，請重新整理頁面再試。",
  rate_limited: `今天的免費判讀次數（${limits.analyzePerDay} 次）已用完，明天再來；急迫的話請直接撥 165。`,
  image_unavailable: "讀取截圖的 AI 服務暫時忙碌，請稍後再試，或改為直接貼上訊息文字。",
  ai_unavailable: "AI 服務暫時忙碌或今日額度已滿，請稍後再試；急迫的話請直接撥 165。",
  internal: "系統發生錯誤，請稍後再試。",
};

function recordStats(row: Record<string, unknown>) {
  after(async () => {
    await db().from("usage_stats").insert(row);
  });
}

export async function POST(request: Request) {
  const started = Date.now();
  const json = await request.json().catch(() => null);
  const parsed = bodySchema.safeParse(json);
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: AnalyzeEvent) => controller.enqueue(encoder.encode(`${JSON.stringify(e)}\n`));
      const fail = (code: ErrorCode, inputKind = "text") => {
        send({ type: "error", code, message: MESSAGES[code] });
        recordStats({
          input_kind: inputKind,
          outcome: code === "rate_limited" ? "rate_limited" : code === "invalid_input" ? "invalid" : "error",
          latency_ms: Date.now() - started,
        });
      };

      try {
        if (!parsed.success) return fail("invalid_input");
        const { text, image, turnstileToken } = parsed.data;
        const kind = image ? (text.trim() ? "mixed" : "image") : "text";
        if (image && Buffer.byteLength(image.split(",")[1] ?? "", "base64") > limits.imageMaxBytes) {
          return fail("invalid_input", kind);
        }

        send({ type: "progress", step: "verify" });
        const ip = clientIp(request.headers);
        if (!(await verifyTurnstile(turnstileToken, ip))) return fail("turnstile_failed", kind);
        const rl = await takeRateLimit("analyze", hashIp(ip), limits.analyzePerDay);
        if (!rl.allowed) return fail("rate_limited", kind);

        const { report, inputKind } = await analyze({ text, imageDataUrl: image }, (step) =>
          send({ type: "progress", step }),
        );
        send({ type: "result", report });
        recordStats({
          input_kind: inputKind,
          outcome: "ok",
          risk_level: report.level,
          risk_score: report.score,
          scam_type: report.scamType,
          provider: report.provider,
          latency_ms: Date.now() - started,
        });
      } catch (e) {
        if (e instanceof ImageUnavailableError) fail("image_unavailable", "image");
        else if (e instanceof LlmUnavailableError) fail("ai_unavailable");
        else {
          // 不記錄訊息內容，只記錯誤類型
          const status = e instanceof Error ? (e.message.match(/^(Groq|Gemini) HTTP \d+/)?.[0] ?? "") : "";
          console.error("analyze failed:", e instanceof Error ? e.name : "unknown", status);
          fail("internal");
        }
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
}
