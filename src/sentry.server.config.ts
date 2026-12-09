import * as Sentry from "@sentry/nextjs";
import { privateDataCollection, scrubBreadcrumb, scrubEvent } from "@/lib/sentry-scrub";

// 伺服器端崩潰監控：不附區域變數（可能含訊息原文）、不送請求本文。
const dsn = process.env.SENTRY_DSN;

Sentry.init({
  dsn,
  enabled: Boolean(dsn),
  environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV,
  dataCollection: privateDataCollection,
  beforeSend: scrubEvent,
  beforeBreadcrumb: scrubBreadcrumb,
});
