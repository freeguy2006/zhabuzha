import * as Sentry from "@sentry/nextjs";
import { privateDataCollection, scrubBreadcrumb, scrubEvent } from "@/lib/sentry-scrub";

// 瀏覽器端崩潰監控：只收錯誤，不開 Session Replay、不開效能追蹤、不送個資。
// 沒設定 NEXT_PUBLIC_SENTRY_DSN 時完全不啟用。
const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

Sentry.init({
  dsn,
  enabled: Boolean(dsn),
  environment: process.env.NEXT_PUBLIC_VERCEL_ENV ?? process.env.NODE_ENV,
  dataCollection: privateDataCollection,
  beforeSend: scrubEvent,
  beforeBreadcrumb: scrubBreadcrumb,
});
