// 登入完成後要回到的頁面。只接受站內路徑，防止被利用成「開放式轉址」（例如 //evil.com）。純函式，有單元測試。
export function safeNextPath(next: string | null | undefined, fallback = "/history"): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  if (/[\u0000-\u001f]/.test(next)) return fallback;
  return next;
}

// 改變帳號狀態的請求只接受本站發出的（Origin 不同就拒絕）
export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true; // 同源的部分請求不帶 Origin；跨站 fetch 一定會帶
  try {
    return new URL(origin).host === new URL(request.url).host;
  } catch {
    return false;
  }
}
