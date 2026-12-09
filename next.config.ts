import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";

// 安全標頭。CSP 只限制「誰能把本站嵌進 iframe」與 object／base／form，沒有限制 script：
// 用 nonce 的嚴格 script CSP 需要每頁動態渲染，和 cacheComponents 衝突（見 Next 文件 content-security-policy）；
// 本站不渲染任何使用者提供的 HTML（React 自動跳脫），XSS 風險低。
const securityHeaders = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

const nextConfig: NextConfig = {
  async headers() {
    return [
      { source: "/(.*)", headers: securityHeaders },
      // service worker 不可被快取，否則更新後舊版還會繼續處理分享
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }] },
    ];
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

// 原始碼對照表（source map）只在設定 SENTRY_AUTH_TOKEN 時上傳；沒設定時照常建置
export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  widenClientFileUpload: true,
  silent: !process.env.CI,
  telemetry: false,
});
