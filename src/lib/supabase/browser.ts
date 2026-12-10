import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";

// 瀏覽器端的 Supabase 用戶端（公開金鑰、受 RLS 限制），登入狀態存在 cookie。
// 只用來登入、登出、讀取與刪除「自己的」判讀紀錄。
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

export const authAvailable = Boolean(url && key);

let client: SupabaseClient | null = null;
export function browserClient(): SupabaseClient {
  if (!url || !key) throw new Error("缺少 Supabase 公開設定");
  client ??= createBrowserClient(url, key);
  return client;
}
