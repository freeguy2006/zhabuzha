import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { env } from "@/lib/config";

// 讀寫登入狀態（cookie）的 Supabase 用戶端，只在 Route Handler 使用（可寫 cookie，過期時會自動換新）。
// 用公開金鑰，權限受 RLS 限制；需要略過 RLS 的操作用 lib/db.ts。
export async function authClient() {
  const store = await cookies();
  return createServerClient(env.supabaseUrl(), env.supabasePublishable(), {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          list.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          // 只有 Server Component 不能寫 cookie；本專案只在 Route Handler 呼叫
        }
      },
    },
  });
}

// 目前登入者的 id（驗證過簽章的 JWT）。沒登入、驗證失敗或沒設定金鑰都回 null，當訪客處理。
export async function currentUserId(): Promise<string | null> {
  try {
    const supabase = await authClient();
    const { data, error } = await supabase.auth.getClaims();
    const sub = data?.claims?.sub;
    return !error && typeof sub === "string" ? sub : null;
  } catch {
    return null;
  }
}
