import type { ErrorEvent } from "@sentry/nextjs";
import { describe, expect, it } from "vitest";
import { scrubBreadcrumb, scrubEvent } from "./sentry-scrub";

describe("scrubEvent", () => {
  it("移除請求本文、查詢字串與使用者資訊，錯誤訊息遮蔽個資", () => {
    const event = {
      type: undefined,
      request: { url: "https://x.app/api/analyze?q=1", data: '{"text":"我的電話 0912345678"}', cookies: { a: "b" } },
      user: { ip_address: "1.2.3.4" },
      exception: { values: [{ type: "Error", value: "失敗：0912345678", stacktrace: { frames: [{ vars: { text: "原文" } }] } }] },
      breadcrumbs: [
        { category: "console", message: "原文" },
        { category: "fetch", data: { url: "https://db.supabase.co/rest/v1/scam_domains?domain=in.(evil.top)", method: "GET", status_code: 200 } },
      ],
    } as unknown as ErrorEvent;
    const out = scrubEvent(event)!;
    expect(out.request).toEqual({ url: "https://x.app/api/analyze" });
    expect(out.user).toBeUndefined();
    expect(out.exception!.values![0].value).not.toContain("0912345678");
    expect(out.exception!.values![0].stacktrace!.frames![0].vars).toBeUndefined();
    expect(out.breadcrumbs).toEqual([
      { category: "fetch", data: { url: "https://db.supabase.co", method: "GET", status_code: 200 } },
    ]);
  });
});

describe("scrubBreadcrumb", () => {
  it("RDAP 網址只留網域，不留查詢的可疑網域", () => {
    const b = scrubBreadcrumb({ category: "http", data: { url: "https://rdap.org/domain/evil.top", method: "GET" } });
    expect(b?.data?.url).toBe("https://rdap.org");
  });
  it("自家 API 只留路徑，不留查詢字串", () => {
    const b = scrubBreadcrumb({ category: "fetch", data: { url: "/api/analyze?x=1", method: "POST" } });
    expect(b?.data?.url).toBe("/api/analyze");
  });
});
