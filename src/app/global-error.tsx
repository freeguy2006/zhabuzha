"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";
import { t } from "@/lib/i18n/zh-TW";

// 根 layout 也壞掉時的最後防線：回報 Sentry，並給使用者重新整理與撥 165 的出口
export default function GlobalError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="zh-Hant-TW">
      <body style={{ fontFamily: "system-ui, sans-serif", padding: "2rem", lineHeight: 1.7, color: "#14212b" }}>
        <h1 style={{ color: "#0f3d57" }}>{t.errors.crashTitle}</h1>
        <p>{t.errors.crashBody}</p>
        <p>
          <button type="button" onClick={() => retry()}>
            {t.errors.retry}
          </button>{" "}
          <a href="tel:165">{t.report.call165}</a>
        </p>
      </body>
    </html>
  );
}
