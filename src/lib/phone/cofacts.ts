// Cofacts 開放資料（CC BY-SA 4.0）→「社群回報號碼表」的彙整邏輯（純函式，有單元測試）。
// 由 scripts/import-cofacts-phones.mjs 以 Node 直接載入，所以這個檔案只能 import 型別（不能有值的 import）。
//
// 做法：找出被 Cofacts 查核者標為「含有不實訊息」（RUMOR）的回報訊息，抽出其中的電話號碼，
// 統計每支號碼出現在幾則這類訊息。只存號碼、次數、Cofacts 文章編號與日期，不存訊息原文。
import type { PhoneCheck, PhoneKind } from "@/lib/types";

// ---------------------------------------------------------------
// 串流 CSV（RFC 4180：引號內可有逗號、換行與 "" 跳脫），資料可分段送進來
// ---------------------------------------------------------------
export function createCsvParser(onRow: (fields: string[]) => void) {
  let field = "";
  let row: string[] = [];
  let inQuotes = false;
  let quoteSeen = false; // 引號內遇到 "，要看下一個字元才知道是跳脫還是結束
  let skipLf = false; // 剛處理完 \r，下一個 \n 要略過

  const endRow = () => {
    row.push(field);
    field = "";
    if (row.length > 1 || row[0] !== "") onRow(row);
    row = [];
  };

  function push(chunk: string) {
    let i = 0;
    const n = chunk.length;
    while (i < n) {
      if (skipLf) {
        skipLf = false;
        if (chunk[i] === "\n") {
          i++;
          continue;
        }
      }
      if (inQuotes) {
        if (quoteSeen) {
          quoteSeen = false;
          if (chunk[i] === '"') {
            field += '"';
            i++;
            continue;
          }
          inQuotes = false; // 引號結束，這個字元照一般規則處理
          continue;
        }
        const q = chunk.indexOf('"', i);
        if (q < 0) {
          field += chunk.slice(i);
          return;
        }
        field += chunk.slice(i, q);
        quoteSeen = true;
        i = q + 1;
        continue;
      }
      const c = chunk[i];
      if (c === '"') inQuotes = true;
      else if (c === ",") {
        row.push(field);
        field = "";
      } else if (c === "\n") endRow();
      else if (c === "\r") {
        endRow();
        skipLf = true;
      } else field += c;
      i++;
    }
  }

  function end() {
    if (field !== "" || row.length > 0) endRow();
  }

  return { push, end };
}

// 第一列當欄位名稱，之後每列轉成物件
export function createCsvRecordParser(onRecord: (rec: Record<string, string>) => void) {
  let header: string[] | null = null;
  return createCsvParser((fields) => {
    if (!header) {
      header = fields.map((h) => h.replace(/^﻿/, "").trim());
      return;
    }
    const rec: Record<string, string> = {};
    header.forEach((h, i) => (rec[h] = fields[i] ?? ""));
    onRecord(rec);
  });
}

// ---------------------------------------------------------------
// 彙整
// ---------------------------------------------------------------
export interface PhoneReportRow {
  digits: string;
  kind: PhoneKind;
  rumor_count: number; // 出現在幾則「含有不實訊息」的回報
  not_rumor_count: number; // 出現在幾則「含有正確訊息」的回報（官方客服等號碼常在這類）
  article_ids: string[]; // 最近的 RUMOR 回報（最多 3 則），連到 cofacts.tw/article/<id> 讓使用者看查核內容
  last_seen: string; // YYYY-MM-DD
}

type Extract = (text: string, max: number) => PhoneCheck[];

// 免付費與特殊號碼不收：常是銀行、政府的真客服，被引用在謠言裡也不代表號碼有問題
const STORED_KINDS = new Set<PhoneKind>(["mobile", "landline", "premium", "foreign"]);
// 一則訊息超過這麼多支號碼，多半是「各縣市專線一覽」之類的清單，整則略過
const MAX_PHONES_PER_ARTICLE = 5;
const KEEP_ARTICLES = 3;

export interface AggregatorOptions {
  extract: Extract;
  // 只採計這些分類（Cofacts 的分類 id）的文章；不給就全部採計
  categoryIds?: Set<string>;
}

export function createCofactsAggregator(opts: AggregatorOptions) {
  const inCategory = new Set<string>();
  const rumor = new Set<string>();
  const notRumor = new Set<string>();
  const stats = new Map<string, { kind: PhoneKind; rumor: { id: string; at: string }[]; notRumor: number }>();
  const counts = { articles: 0, articlesUsed: 0, skippedLists: 0 };

  return {
    // article_categories.csv
    addArticleCategory(r: Record<string, string>) {
      if (!opts.categoryIds || r.status !== "NORMAL" || !opts.categoryIds.has(r.categoryId)) return;
      if (Number(r.negativeFeedbackCount || 0) > Number(r.positiveFeedbackCount || 0)) return;
      inCategory.add(r.articleId);
    },

    // article_replies.csv：只看沒被刪除、而且讀者回饋沒有明顯反對的查核
    addArticleReply(r: Record<string, string>) {
      if (r.status !== "NORMAL") return;
      if (Number(r.negativeFeedbackCount || 0) > Number(r.positiveFeedbackCount || 0)) return;
      if (r.replyType === "RUMOR") rumor.add(r.articleId);
      else if (r.replyType === "NOT_RUMOR") notRumor.add(r.articleId);
    },

    // articles.csv（要在前兩者之後送）
    addArticle(r: Record<string, string>) {
      counts.articles++;
      if (r.status !== "NORMAL") return;
      const isRumor = rumor.has(r.id);
      const isNotRumor = notRumor.has(r.id);
      if (!isRumor && !isNotRumor) return;
      if (opts.categoryIds && !inCategory.has(r.id)) return;
      const phones = opts.extract(r.text ?? "", MAX_PHONES_PER_ARTICLE + 1);
      if (phones.length > MAX_PHONES_PER_ARTICLE) {
        counts.skippedLists++;
        return;
      }
      const at = (r.createdAt ?? "").slice(0, 10);
      let used = false;
      for (const p of phones) {
        if (!STORED_KINDS.has(p.kind)) continue;
        let s = stats.get(p.digits);
        if (!s) {
          s = { kind: p.kind, rumor: [], notRumor: 0 };
          stats.set(p.digits, s);
        }
        if (isRumor) s.rumor.push({ id: r.id, at });
        if (isNotRumor) s.notRumor++;
        used = true;
      }
      if (used) counts.articlesUsed++;
    },

    // 只留下「不實」多於「正確」的號碼
    result(): PhoneReportRow[] {
      const rows: PhoneReportRow[] = [];
      for (const [digits, s] of stats) {
        if (s.rumor.length === 0 || s.rumor.length <= s.notRumor) continue;
        const recent = [...s.rumor].sort((a, b) => b.at.localeCompare(a.at));
        rows.push({
          digits,
          kind: s.kind,
          rumor_count: s.rumor.length,
          not_rumor_count: s.notRumor,
          article_ids: recent.slice(0, KEEP_ARTICLES).map((x) => x.id),
          last_seen: recent[0].at,
        });
      }
      return rows.sort((a, b) => b.rumor_count - a.rumor_count || a.digits.localeCompare(b.digits));
    },

    stats: () => ({ ...counts, rumorArticles: rumor.size, notRumorArticles: notRumor.size, categoryArticles: inCategory.size }),
  };
}
