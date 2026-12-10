import "server-only";
import { db } from "@/lib/db";
import type { Report } from "@/lib/types";
import { type InputKind, toStoredReport } from "./stored";

// 登入者的報告存進「我的紀錄」（已遮蔽個資、不含原文）。失敗不影響判讀結果。
export async function saveReport(userId: string, report: Report, inputKind: InputKind): Promise<boolean> {
  try {
    const { error } = await db().from("reports").insert({ user_id: userId, ...toStoredReport(report, inputKind) });
    if (error) console.error("save report failed:", error.code);
    return !error;
  } catch (e) {
    console.error("save report failed:", e instanceof Error ? e.name : "unknown");
    return false;
  }
}
