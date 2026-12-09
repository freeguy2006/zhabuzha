import { describe, expect, it } from "vitest";
import { classify, extractPhones, isPhoneOnly } from "./parse";

describe("classify", () => {
  it("手機：各種寫法都正規化成 09 開頭", () => {
    for (const raw of ["0912345678", "0912-345-678", "0912 345 678"]) {
      expect(classify(raw)).toMatchObject({ digits: "0912345678", kind: "mobile", flags: [] });
    }
  });

  it("+886 9 開頭：手機，標記國際格式", () => {
    expect(classify("+886 912 345 678")).toMatchObject({
      digits: "0912345678",
      kind: "mobile",
      flags: ["intl_display"],
    });
  });

  it("市話：(02)2745-8080、04-2345-6789、037-123456", () => {
    expect(classify("(02)2745-8080")).toMatchObject({ digits: "0227458080", kind: "landline" });
    expect(classify("04-2345-6789")).toMatchObject({ digits: "0423456789", kind: "landline" });
    expect(classify("037-123456")).toMatchObject({ digits: "037123456", kind: "landline" });
  });

  it("市話長度要符合區碼：02 是 10 碼，04 是 9～10 碼，其他 9 碼", () => {
    expect(classify("049-2345678")).toMatchObject({ digits: "0492345678", kind: "landline" });
    expect(classify("04-723-4567")).toMatchObject({ digits: "047234567", kind: "landline" });
    expect(classify("089-123456")).toMatchObject({ digits: "089123456", kind: "landline" });
    expect(classify("07-123-4567")).toMatchObject({ digits: "071234567", kind: "landline" });
    expect(classify("02-234-5678")).toBeNull(); // 台北已是 8 碼
    expect(classify("0691063550")).toBeNull(); // 公文字號，06 只有 7 碼
    expect(classify("05-2673-9640")).toBeNull();
  });

  it("「+0912…」把 + 當連接符號：當國內手機，不是國外號碼", () => {
    expect(classify("+0977440310")).toMatchObject({ digits: "0977440310", kind: "mobile" });
    expect(extractPhones("截圖+王小明+0912345678+住中壢").map((p) => p.digits)).toEqual(["0912345678"]);
  });

  it("+886 加市話：境外偽裝成國內市話", () => {
    expect(classify("+886-2-2745-8080")).toMatchObject({
      digits: "0227458080",
      kind: "landline",
      flags: ["intl_display", "intl_landline"],
    });
  });

  it("免付費 0800／0809", () => {
    expect(classify("0800-024-365")?.kind).toBe("toll_free");
    expect(classify("0809-123-456")?.kind).toBe("toll_free");
  });

  it("高付費語音 0204／0208／0209；0203 不算", () => {
    for (const raw of ["0204-123-456", "0208123456", "0209-123-456"]) {
      expect(classify(raw)).toMatchObject({ kind: "premium", flags: ["premium_rate"] });
    }
    expect(classify("0203-123-456")).toBeNull();
  });

  it("國外號碼", () => {
    expect(classify("+63 917 123 4567")).toMatchObject({ digits: "+639171234567", kind: "foreign", flags: ["foreign_country"] });
  });

  it("+165、+110：冒用", () => {
    expect(classify("+165")).toMatchObject({ kind: "special", flags: ["spoof_hotline"] });
    expect(classify("+110")?.flags).toEqual(["spoof_hotline"]);
  });
});

describe("extractPhones", () => {
  it("從訊息中找出號碼，去除重複", () => {
    const r = extractPhones("請撥打本行客服專線(02)2745-8080，或手機 0912-345-678、0912345678 聯絡專員");
    expect(r.map((p) => p.digits)).toEqual(["0227458080", "0912345678"]);
  });

  it("不把日期、金額、驗證碼、帳號、身分證當成電話", () => {
    const text =
      "【玉山銀行】您的信用卡末四碼1234於12/09 14:32消費NT$1,280，驗證碼482913，帳號012-345678901234，身分證A123456789，2026-12-09";
    expect(extractPhones(text)).toEqual([]);
  });

  it("165、110 本身不是要查的號碼（不含 + 時不列出）", () => {
    expect(extractPhones("有疑慮請撥打 165 反詐騙諮詢專線或 110 報案")).toEqual([]);
  });
});

describe("isPhoneOnly", () => {
  it("只有號碼與標點：是", () => {
    const text = " 0912-345-678，(02)2745-8080 ";
    expect(isPhoneOnly(text, extractPhones(text))).toBe(true);
  });
  it("還有其他文字：否", () => {
    const text = "這支 0912345678 一直打來";
    expect(isPhoneOnly(text, extractPhones(text))).toBe(false);
  });
});
