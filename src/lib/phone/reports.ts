import "server-only";
import { db } from "@/lib/db";
import type { PhoneCheck } from "@/lib/types";

// 比對本站資料庫裡由 Cofacts 開放資料彙整的號碼表（不連線到 Cofacts 或任何第三方）。
// 查詢失敗不影響判讀：當作沒有回報紀錄（這個函式絕不丟錯，因為它和 AI 呼叫並行、稍後才 await）。
export async function attachPhoneReports(phones: PhoneCheck[]): Promise<PhoneCheck[]> {
  const digits = phones.filter((p) => p.kind !== "toll_free" && p.kind !== "special").map((p) => p.digits);
  if (digits.length === 0) return phones;
  let rows: Record<string, unknown>[];
  try {
    const { data, error } = await db()
      .from("phone_reports")
      .select("digits, rumor_count, not_rumor_count, article_ids")
      .in("digits", digits)
      .eq("hidden", false);
    if (error || !data) return phones;
    rows = data;
  } catch {
    return phones;
  }
  const hits = new Map(rows.map((r) => [r.digits as string, r]));
  return phones.map((p) => {
    const r = hits.get(p.digits);
    const count = Number(r?.rumor_count ?? 0);
    if (!r || count <= Number(r.not_rumor_count ?? 0)) return p;
    return {
      ...p,
      flags: [...p.flags, "community_reported"],
      reports: { count, articleIds: ((r.article_ids as string[] | null) ?? []).slice(0, 3) },
    };
  });
}
