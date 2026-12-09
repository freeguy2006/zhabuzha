import * as Sentry from "@sentry/nextjs";

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./sentry.server.config");
  }
}

// 未被攔截的伺服器錯誤自動回報（經 scrubEvent 過濾）
export const onRequestError = Sentry.captureRequestError;
