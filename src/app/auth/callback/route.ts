import { NextResponse } from "next/server";
import { safeNextPath } from "@/lib/auth/next-path";
import { authClient } from "@/lib/supabase/server";

// Google 登入完成後回到這裡：用授權碼換登入狀態（寫入 cookie），再回到原本要去的頁面
export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const next = safeNextPath(url.searchParams.get("next"));
  if (code) {
    const supabase = await authClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(next, url.origin));
    console.error("auth callback failed:", error.code ?? error.name);
  }
  return NextResponse.redirect(new URL("/login?error=1", url.origin));
}
