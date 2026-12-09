// Service worker 尚未接手時的保險：不讀取內容，直接導回首頁（分享內容不經伺服器處理）。
export function POST(request: Request) {
  return Response.redirect(new URL("/", request.url), 303);
}

export function GET(request: Request) {
  return Response.redirect(new URL("/", request.url), 303);
}
