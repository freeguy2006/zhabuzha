import type { Breadcrumb, ErrorEvent } from "@sentry/nextjs";
import { maskPII } from "./privacy/pii";

// Sentry 只收「哪裡壞了」，不收使用者內容：
// - 不送請求本文、cookie、查詢字串、使用者資訊
// - 外連網址只留網域（Supabase 查詢與 RDAP 網址裡含有使用者訊息中的網域）
// - 不收 console 紀錄；錯誤訊息截短並遮蔽個資
const MAX_TEXT = 300;

// Sentry v11：dataCollection 一旦傳入，沒寫的項目會變成「收集」，所以每一項都明確關掉
export const privateDataCollection = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [],
  urlQueryParams: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
};

function originOnly(url: unknown): string | undefined {
  if (typeof url !== "string") return undefined;
  try {
    const u = new URL(url, "http://local");
    return u.origin === "http://local" ? u.pathname : u.origin; // 自家 API 留路徑，外部只留網域
  } catch {
    return undefined;
  }
}

const clean = (s: string) => maskPII(s).slice(0, MAX_TEXT);

export function scrubEvent(event: ErrorEvent): ErrorEvent | null {
  if (event.request) {
    delete event.request.data;
    delete event.request.cookies;
    delete event.request.query_string;
    delete event.request.headers;
    if (event.request.url) event.request.url = event.request.url.split("?")[0];
  }
  delete event.user;
  delete event.extra;
  if (event.message) event.message = clean(event.message);
  for (const ex of event.exception?.values ?? []) {
    if (ex.value) ex.value = clean(ex.value);
    for (const frame of ex.stacktrace?.frames ?? []) delete frame.vars;
  }
  event.breadcrumbs = event.breadcrumbs?.map(scrubBreadcrumb).filter((b): b is Breadcrumb => b !== null);
  return event;
}

export function scrubBreadcrumb(b: Breadcrumb): Breadcrumb | null {
  if (b.category === "console" || b.category?.startsWith("ui.input")) return null;
  if (b.data) {
    const url = originOnly(b.data.url);
    b.data = { method: b.data.method, status_code: b.data.status_code, ...(url ? { url } : {}) };
  }
  if (b.message) b.message = clean(b.message);
  return b;
}
