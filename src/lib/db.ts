import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { env } from "@/lib/config";

// 伺服器專用的 Supabase 用戶端（秘密金鑰，略過 RLS）。絕不可在瀏覽器使用。
let client: SupabaseClient | null = null;

export function db(): SupabaseClient {
  if (!client) {
    client = createClient(env.supabaseUrl(), env.supabaseSecret(), {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return client;
}
