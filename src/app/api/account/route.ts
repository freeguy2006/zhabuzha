import * as Sentry from "@sentry/nextjs";
import { sameOrigin } from "@/lib/auth/next-path";
import { db } from "@/lib/db";
import { t } from "@/lib/i18n/zh-TW";
import { authClient } from "@/lib/supabase/server";

// 刪除帳號（T22）：立即刪除帳號與全部判讀紀錄，無法復原。
export async function DELETE(request: Request) {
  if (!sameOrigin(request)) return Response.json({ error: t.server.forbidden }, { status: 403 });
  const supabase = await authClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (typeof userId !== "string") return Response.json({ error: t.server.notSignedIn }, { status: 401 });

  // 先登出所有裝置（撤銷登入憑證、清掉 cookie），再刪紀錄與帳號
  await supabase.auth.signOut({ scope: "global" }).catch(() => undefined);
  const admin = db();
  const reports = await admin.from("reports").delete().eq("user_id", userId);
  const account = await admin.auth.admin.deleteUser(userId);
  if (reports.error || account.error) {
    console.error("delete account failed:", reports.error?.code ?? "", account.error?.status ?? "");
    Sentry.captureException(new Error("delete account failed"));
    return Response.json({ error: t.server.internal }, { status: 500 });
  }
  return Response.json({ ok: true });
}
