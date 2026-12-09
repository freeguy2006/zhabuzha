import { describe, expect, it } from "vitest";
import { createCofactsAggregator, createCsvParser, createCsvRecordParser, judgeOccurrence, plausibleForeign } from "./cofacts";
import { findPhones } from "./parse";

function parseAll(chunks: string[]) {
  const rows: string[][] = [];
  const p = createCsvParser((r) => rows.push(r));
  for (const c of chunks) p.push(c);
  p.end();
  return rows;
}

describe("createCsvParser", () => {
  it("處理引號內的逗號、換行與跳脫引號", () => {
    const csv = 'id,text\n1,"你好,世界"\n2,"第一行\n第二行"\n3,"他說""快匯款"""\n';
    expect(parseAll([csv])).toEqual([
      ["id", "text"],
      ["1", "你好,世界"],
      ["2", "第一行\n第二行"],
      ["3", '他說"快匯款"'],
    ]);
  });

  it("資料在任何位置被切成兩段都能正確解析", () => {
    const csv = 'a,b\r\n"x""y",z\r\n"多\r\n行",w\n';
    const whole = parseAll([csv]);
    for (let cut = 1; cut < csv.length; cut++) {
      expect(parseAll([csv.slice(0, cut), csv.slice(cut)])).toEqual(whole);
    }
    expect(whole).toEqual([
      ["a", "b"],
      ['x"y', "z"],
      ["多\r\n行", "w"],
    ]);
  });

  it("最後一列沒有換行也會輸出，空行略過", () => {
    expect(parseAll(["a,b\n\n1,2"])).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });
});

describe("createCsvRecordParser", () => {
  it("用第一列當欄位名稱（去掉 BOM）", () => {
    const recs: Record<string, string>[] = [];
    const p = createCsvRecordParser((r) => recs.push(r));
    p.push("﻿id,status\nA1,NORMAL\n");
    p.end();
    expect(recs).toEqual([{ id: "A1", status: "NORMAL" }]);
  });
});

describe("createCofactsAggregator", () => {
  const reply = (articleId: string, replyType: string, extra: Record<string, string> = {}) => ({
    articleId,
    replyType,
    status: "NORMAL",
    positiveFeedbackCount: "0",
    negativeFeedbackCount: "0",
    ...extra,
  });
  const article = (id: string, text: string, createdAt = "2026-01-01T00:00:00Z") => ({
    id,
    text,
    status: "NORMAL",
    createdAt,
  });

  const rumorOnly = (texts: Record<string, string>) => {
    const agg = createCofactsAggregator({ find: findPhones });
    for (const id of Object.keys(texts)) agg.addArticleReply(reply(id, "RUMOR"));
    for (const [id, text] of Object.entries(texts)) agg.addArticle(article(id, text));
    return agg.result().map((r) => r.digits);
  };

  it("統計號碼出現在幾則不實回報，保留最近的文章編號", () => {
    const agg = createCofactsAggregator({ find: findPhones });
    for (const id of ["a1", "a2", "a3", "a4"]) agg.addArticleReply(reply(id, "RUMOR"));
    agg.addArticle(article("a1", "穩賺不賠，加我 0912-345-678", "2026-01-01T00:00:00Z"));
    agg.addArticle(article("a2", "飆股老師專線 0912345678", "2026-03-01T00:00:00Z"));
    agg.addArticle(article("a3", "保證獲利，加賴 0912 345 678", "2026-02-01T00:00:00Z"));
    agg.addArticle(article("a4", "+886 912-345-678 > 訊息 包裹待領", "2025-12-01T00:00:00Z"));
    expect(agg.result()).toEqual([
      {
        digits: "0912345678",
        kind: "mobile",
        rumor_count: 4,
        not_rumor_count: 0,
        article_ids: ["a2", "a3", "a1"],
        last_seen: "2026-03-01",
      },
    ]);
  });

  it("受害者欄位的號碼不收（假傳票的被告人、假訂單的收件人、借款表單）", () => {
    expect(
      rumorOnly({
        a1: "訴訟警告 被告人：王小明 被告人電話：0912345678 請洽 0987654321 林專員",
        a2: "訂單成立 收件人電話:0933111222 地址:台北市",
        a3: "1.借款人姓名:林小美 2.聯絡電話:0955111222",
        a4: "兌獎手機門號: 0966111222 兌獎姓名:張小華",
        a5: "已匯款會員帳\n號:x123x與0977111222 是否已送件",
      }),
    ).toEqual(["0987654321"]);
  });

  it("手機要有聯絡字眼或是截圖裡的發訊者，沒有前後文的不收", () => {
    expect(
      rumorOnly({
        a1: "包裹待領 0912345678 請點連結",
        a2: "垃圾內容 正在與 0905 469 541 互傳訊息",
        a3: "要儲存 0916480974 嗎？",
      }),
    ).toEqual(["0905469541", "0916480974"]);
  });

  it("市話、免付費、特殊號碼不收（常是被冒用的真客服）", () => {
    expect(rumorOnly({ a1: "台新銀行客服專線:02-2655-3355，或撥 0800-123-456、+165" })).toEqual([]);
  });

  it("國外號碼：長度合理才收（截圖截斷、黏到後面數字的不收）", () => {
    expect(
      rumorOnly({
        a1: "15:37 +60 11 1774 1216 > 加入並分享",
        a2: "+1 (573) 401-0318 000 今天",
        a3: "LINE < +33 6 03 71 86 ...",
      }),
    ).toEqual(["+601117741216"]);
    expect(plausibleForeign("+15734010318")).toBe(true);
    expect(plausibleForeign("+336037186")).toBe(false);
  });

  it("出現在正確訊息（不限分類）的次數不少於不實訊息時不收", () => {
    const agg = createCofactsAggregator({ find: findPhones, categoryIds: new Set(["scam"]) });
    agg.addArticleCategory({ articleId: "r1", categoryId: "scam", status: "NORMAL" });
    agg.addArticleCategory({ articleId: "n1", categoryId: "other", status: "NORMAL" });
    agg.addArticleReply(reply("r1", "RUMOR"));
    agg.addArticleReply(reply("n1", "NOT_RUMOR"));
    agg.addArticle(article("r1", "請洽 0912-111-222 王專員"));
    agg.addArticle(article("n1", "里長服務電話 0912111222"));
    expect(agg.result()).toEqual([]);
  });

  it("已刪除或被讀者否定的查核不算", () => {
    const agg = createCofactsAggregator({ find: findPhones });
    agg.addArticleReply(reply("a2", "RUMOR", { status: "DELETED" }));
    agg.addArticleReply(reply("a3", "RUMOR", { negativeFeedbackCount: "3", positiveFeedbackCount: "1" }));
    agg.addArticle(article("a2", "請洽 0911111111"));
    agg.addArticle(article("a3", "請洽 0922222222"));
    expect(agg.result()).toEqual([]);
  });

  it("號碼太多的訊息（專線一覽表）整則略過", () => {
    const agg = createCofactsAggregator({ find: findPhones });
    agg.addArticleReply(reply("a1", "RUMOR"));
    agg.addArticle(article("a1", "請洽 0911111111 0922222222 0933333333 0944444444 0955555555 0966666666"));
    expect(agg.result()).toEqual([]);
    expect(agg.stats().skippedLists).toBe(1);
  });

  it("有指定分類時只採計該分類的不實回報", () => {
    const agg = createCofactsAggregator({ find: findPhones, categoryIds: new Set(["scam"]) });
    agg.addArticleCategory({ articleId: "a1", categoryId: "scam", status: "NORMAL" });
    agg.addArticleCategory({ articleId: "a2", categoryId: "health", status: "NORMAL" });
    agg.addArticleReply(reply("a1", "RUMOR"));
    agg.addArticleReply(reply("a2", "RUMOR"));
    agg.addArticle(article("a1", "投資群組請洽 0911111111"));
    agg.addArticle(article("a2", "喝這個治百病請洽 0922222222"));
    expect(agg.result().map((r) => r.digits)).toEqual(["0911111111"]);
  });

  it("judgeOccurrence 回報略過原因", () => {
    const t = "被告人電話：0912345678";
    expect(judgeOccurrence(t, findPhones(t)[0])).toBe("victim");
    const u = "專線 02-2655-3355";
    expect(judgeOccurrence(u, findPhones(u)[0])).toBe("kind");
  });
});
