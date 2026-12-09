import { describe, expect, it } from "vitest";
import { createCofactsAggregator, createCsvParser, createCsvRecordParser } from "./cofacts";
import { extractPhones } from "./parse";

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

  it("統計號碼出現在幾則不實回報，保留最近的文章編號", () => {
    const agg = createCofactsAggregator({ extract: extractPhones });
    for (const id of ["a1", "a2", "a3", "a4"]) agg.addArticleReply(reply(id, "RUMOR"));
    agg.addArticle(article("a1", "穩賺不賠，加我 0912-345-678", "2026-01-01T00:00:00Z"));
    agg.addArticle(article("a2", "飆股老師 0912345678", "2026-03-01T00:00:00Z"));
    agg.addArticle(article("a3", "保證獲利 0912 345 678", "2026-02-01T00:00:00Z"));
    agg.addArticle(article("a4", "包裹待領 0912345678", "2025-12-01T00:00:00Z"));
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

  it("出現在正確訊息的次數不少於不實訊息時不收（例如被引用的真客服）", () => {
    const agg = createCofactsAggregator({ extract: extractPhones });
    agg.addArticleReply(reply("r1", "RUMOR"));
    agg.addArticleReply(reply("n1", "NOT_RUMOR"));
    agg.addArticle(article("r1", "接到 02-2345-6789 千萬別接"));
    agg.addArticle(article("n1", "客服電話 02-2345-6789"));
    expect(agg.result()).toEqual([]);
  });

  it("免付費、特殊號碼不收；已刪除或被讀者否定的查核不算", () => {
    const agg = createCofactsAggregator({ extract: extractPhones });
    agg.addArticleReply(reply("a1", "RUMOR"));
    agg.addArticleReply(reply("a2", "RUMOR", { status: "DELETED" }));
    agg.addArticleReply(reply("a3", "RUMOR", { negativeFeedbackCount: "3", positiveFeedbackCount: "1" }));
    agg.addArticle(article("a1", "客服 0800-123-456，或撥 +165"));
    agg.addArticle(article("a2", "0911111111"));
    agg.addArticle(article("a3", "0922222222"));
    expect(agg.result()).toEqual([]);
  });

  it("號碼太多的訊息（專線一覽表）整則略過", () => {
    const agg = createCofactsAggregator({ extract: extractPhones });
    agg.addArticleReply(reply("a1", "RUMOR"));
    agg.addArticle(article("a1", "0911111111 0922222222 0933333333 0944444444 0955555555 0966666666"));
    expect(agg.result()).toEqual([]);
    expect(agg.stats().skippedLists).toBe(1);
  });

  it("有指定分類時只採計該分類的文章", () => {
    const agg = createCofactsAggregator({ extract: extractPhones, categoryIds: new Set(["scam"]) });
    agg.addArticleCategory({ articleId: "a1", categoryId: "scam", status: "NORMAL" });
    agg.addArticleCategory({ articleId: "a2", categoryId: "health", status: "NORMAL" });
    agg.addArticleReply(reply("a1", "RUMOR"));
    agg.addArticleReply(reply("a2", "RUMOR"));
    agg.addArticle(article("a1", "投資群組 0911111111"));
    agg.addArticle(article("a2", "喝這個治百病 0922222222"));
    expect(agg.result().map((r) => r.digits)).toEqual(["0911111111"]);
  });
});
