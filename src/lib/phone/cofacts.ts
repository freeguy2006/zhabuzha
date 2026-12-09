// Cofacts 開放資料（CC BY-SA 4.0）→「社群回報號碼表」的彙整邏輯（純函式，有單元測試）。
// 由 scripts/import-cofacts-phones.mjs 以 Node 直接載入，所以這個檔案只能 import 型別（不能有值的 import）。
//
// 做法：找出被 Cofacts 查核者標為「含有不實訊息」（RUMOR）的回報訊息，抽出其中「詐騙方」的電話號碼，
// 統計每支號碼出現在幾則這類訊息。只存號碼、次數、Cofacts 文章編號與日期，不存訊息原文。
//
// 2026-12-10 用真實資料檢查後改嚴：詐騙訊息裡的號碼很多不是詐騙方的——假傳票的「被告人電話」、
// 假訂單的「收件人電話」是受害者的號碼；假銀行通知裡的市話常是被冒用的真客服。所以：
//   - 不收市話、免付費、特殊號碼，只收手機、國外號碼、高付費語音
//   - 號碼前面是「收件人、被告人、姓名、帳號…」這類欄位的不收（受害者資料）
//   - 手機要有「請洽、專線、加賴…」這類聯絡字眼，或是截圖裡的發訊者（「+886 9xx… > 訊息」「正在與…互傳訊息」）
//   - 出現在「含有正確訊息」回報（不限分類）的次數不少於不實回報的不收
import type { PhoneKind } from "@/lib/types";
import type { PhoneMatch } from "./parse";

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

type FindPhones = (text: string) => PhoneMatch[];

// 免付費與特殊號碼常是銀行、政府的真客服；市話在詐騙訊息裡也常是被冒用的真機構號碼。這些都不收
const STORED_KINDS = new Set<PhoneKind>(["mobile", "premium", "foreign"]);
// 一則訊息超過這麼多支號碼，多半是「各縣市專線一覽」之類的清單，整則略過
const MAX_PHONES_PER_ARTICLE = 5;
const KEEP_ARTICLES = 3;

// 看號碼前 20 字、後 6 字
const BEFORE = 20;
const AFTER = 6;
// 號碼前面是這些欄位：多半是受害者自己的資料（假傳票、假訂單、假借貸表單、中獎通知）
const VICTIM_BEFORE =
  /(收件|收貨|訂購|付款|借款|被告|起訴|兌獎|中獎|姓名|您的|你的|妳的|本人|會員|帳號|賬號|帳戶|賬戶|身分|身份|出生|受損|註冊|被騙|編號|文號|字號|號碼|地址|住址|填寫|發送|\bid\b)/i;
// 號碼前面是這些字：訊息要你聯絡這支號碼
const CONTACT_BEFORE =
  /(請洽|電洽|洽詢|諮詢|詢問|專線|熱線|預約|應徵|聯絡人|聯繫人|連絡人|撥打|來電|回電|致電|加我|加賴|賴|line|客服|專員|經理|主任|小姐|先生|找|私訊|whatsapp|telegram)/i;
// 截圖裡的發訊者：「+886 912-345-678 > 訊息」「正在與 0912 345 678 互傳訊息」「要儲存 0912345678 嗎？」
const SENDER_AFTER = /^\s*(>|＞|訊息|進行的|互傳|嗎)/;
const SENDER_BEFORE = /(正在與|要儲存|來電|未接來電|<|◀)\s*$/;

// 常見國碼的完整號碼長度（含國碼）；截圖裡被截斷或黏到後面數字的號碼不收
const FOREIGN_LENGTHS: [string, number[]][] = [
  ["852", [11]],
  ["853", [11]],
  ["44", [12, 13]],
  ["60", [11, 12]],
  ["86", [13]],
  ["62", [11, 12, 13]],
  ["63", [12]],
  ["65", [10]],
  ["66", [11]],
  ["81", [11, 12]],
  ["82", [11, 12]],
  ["84", [11, 12]],
  ["1", [11]],
];

export function plausibleForeign(digits: string): boolean {
  const n = digits.replace(/^\+/, "");
  for (const [cc, lengths] of FOREIGN_LENGTHS) if (n.startsWith(cc)) return lengths.includes(n.length);
  return n.length >= 10 && n.length <= 13;
}

export type Verdict = "keep" | "kind" | "length" | "victim" | "no_cue";

// 判斷原文中這一處號碼是不是「詐騙方」的號碼。
// 往前看的範圍不跨過上一支號碼（prevEnd）與換行，免得把上一個欄位（例如「被告人電話」）算到這支號碼頭上。
export function judgeOccurrence(text: string, m: PhoneMatch, prevEnd = 0): Verdict {
  const { kind, digits } = m.check;
  if (!STORED_KINDS.has(kind)) return "kind";
  if (kind === "foreign" && !plausibleForeign(digits)) return "length";
  const wide = text.slice(Math.max(0, prevEnd, m.index - BEFORE), m.index);
  // 受害者欄位看得寬一點（截圖文字常被斷行）；聯絡字眼只看同一行
  if (VICTIM_BEFORE.test(wide)) return "victim";
  const before = wide.slice(wide.lastIndexOf("\n") + 1);
  const after = text.slice(m.end, m.end + AFTER);
  if (kind !== "mobile") return "keep";
  if (SENDER_AFTER.test(after) || SENDER_BEFORE.test(before) || CONTACT_BEFORE.test(before)) return "keep";
  return "no_cue";
}

export interface AggregatorOptions {
  find: FindPhones;
  // 只採計這些分類（Cofacts 的分類 id）的不實回報；不給就全部採計。「正確訊息」回報一律不限分類
  categoryIds?: Set<string>;
}

export function createCofactsAggregator(opts: AggregatorOptions) {
  const inCategory = new Set<string>();
  const rumor = new Set<string>();
  const notRumor = new Set<string>();
  const stats = new Map<string, { kind: PhoneKind; rumor: { id: string; at: string }[]; notRumor: number }>();
  const counts = { articles: 0, articlesUsed: 0, skippedLists: 0 };
  const dropped: Record<Exclude<Verdict, "keep">, number> = { kind: 0, length: 0, victim: 0, no_cue: 0 };
  const entry = (digits: string, kind: PhoneKind) => {
    let s = stats.get(digits);
    if (!s) {
      s = { kind, rumor: [], notRumor: 0 };
      stats.set(digits, s);
    }
    return s;
  };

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
      const isRumor = rumor.has(r.id) && (!opts.categoryIds || inCategory.has(r.id));
      const isNotRumor = notRumor.has(r.id);
      if (!isRumor && !isNotRumor) return;
      const text = r.text ?? "";
      const found = opts.find(text);

      // 「正確訊息」裡出現的號碼（官方客服、真實機構）：不限分類、不看前後文，全部記下來抵銷
      if (isNotRumor) {
        const seen = new Set<string>();
        for (const { check } of found) {
          if (seen.has(check.digits)) continue;
          seen.add(check.digits);
          entry(check.digits, check.kind).notRumor++;
        }
      }
      if (!isRumor) return;

      if (new Set(found.map((m) => m.check.digits)).size > MAX_PHONES_PER_ARTICLE) {
        counts.skippedLists++;
        return;
      }
      const kept = new Map<string, PhoneKind>();
      let prevEnd = 0;
      for (const m of found) {
        const v = judgeOccurrence(text, m, prevEnd);
        prevEnd = m.end;
        if (v === "keep") kept.set(m.check.digits, m.check.kind);
        else dropped[v]++;
      }
      const at = (r.createdAt ?? "").slice(0, 10);
      for (const [digits, kind] of kept) entry(digits, kind).rumor.push({ id: r.id, at });
      if (kept.size > 0) counts.articlesUsed++;
    },

    // 只留下「不實」多於「正確」、而且種類要收的號碼
    result(): PhoneReportRow[] {
      const rows: PhoneReportRow[] = [];
      for (const [digits, s] of stats) {
        if (!STORED_KINDS.has(s.kind) || s.rumor.length === 0 || s.rumor.length <= s.notRumor) continue;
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

    stats: () => ({ ...counts, dropped: { ...dropped }, rumorArticles: rumor.size, notRumorArticles: notRumor.size, categoryArticles: inCategory.size }),
  };
}
