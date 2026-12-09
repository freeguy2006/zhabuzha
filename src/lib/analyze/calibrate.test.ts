import { describe, expect, it } from "vitest";
import type { PhoneCheck, UrlCheck } from "@/lib/types";
import { calibrate, findInMessage, levelFromScore } from "./calibrate";
import type { JudgeOutput } from "./schemas";

const base: JudgeOutput = {
  level: "low",
  score: 20,
  scam_type: "非詐騙",
  verdict: "這是一定安全的訊息",
  reasons: [{ text: "語氣正常", quote: "明天見" }],
  advice: ["不需要特別處理"],
  elder_summary: "看起來沒問題",
  elder_actions: ["正常回覆"],
};

const url = (over: Partial<UrlCheck>): UrlCheck => ({
  url: "x.top",
  host: "x.top",
  registrable: "x.top",
  blacklisted: false,
  flags: [],
  ...over,
});

describe("findInMessage", () => {
  it("逐字命中", () => {
    expect(findInMessage("請於今日內繳納罰款", "今日內繳納")).toBe("今日內繳納");
  });
  it("忽略空白差異並回傳原文片段", () => {
    expect(findInMessage("請於 今日內\n繳納罰款", "今日內繳納")).toBe("今日內\n繳納");
  });
  it("改寫過的句子不採用", () => {
    expect(findInMessage("請於今日內繳納罰款", "要求立刻繳錢")).toBeNull();
  });
});

describe("calibrate", () => {
  it("正常訊息：保持大致安全、移除「一定安全」、補上 165 建議", () => {
    const r = calibrate(base, { message: "好啊，明天見！", urlChecks: [] });
    expect(r.level).toBe("low");
    expect(r.verdict).not.toContain("一定安全");
    expect(r.advice.some((a) => a.includes("165"))).toBe(true);
    expect(r.quotes).toEqual(["明天見"]);
  });

  it("命中 165 黑名單：至少 95 分高風險", () => {
    const r = calibrate(base, {
      message: "請到 bbhhshf.cc 領取",
      urlChecks: [url({ host: "bbhhshf.cc", blacklisted: true })],
    });
    expect(r.level).toBe("high");
    expect(r.score).toBeGreaterThanOrEqual(95);
    expect(r.scamType).toBe("其他詐騙");
    expect(r.adjustments[0]).toContain("165");
  });

  it("命中數位發展部清單：至少 95 分，校正說明寫出清單名稱", () => {
    const r = calibrate(base, {
      message: "請到 newebpay55.democrat 付款",
      urlChecks: [url({ host: "newebpay55.democrat", blacklisted: true, blacklistSources: ["moda"] })],
    });
    expect(r.score).toBeGreaterThanOrEqual(95);
    expect(r.adjustments[0]).toContain("數位發展部");
    expect(r.adjustments[0]).not.toContain("165");
  });

  it("冒名網址：至少 85 分", () => {
    const r = calibrate(base, {
      message: "監理站通知 mvdis.pstdcon.top",
      urlChecks: [url({ host: "mvdis.pstdcon.top", flags: ["impersonation"] })],
    });
    expect(r.score).toBeGreaterThanOrEqual(85);
    expect(r.level).toBe("high");
  });

  it("新網域：加分且至少要小心", () => {
    const r = calibrate(base, {
      message: "看看這個 abc.top",
      urlChecks: [url({ registrable: "abc.top", flags: ["new_domain"], domainAgeDays: 3 })],
    });
    expect(r.level).not.toBe("low");
    expect(r.adjustments.join()).toContain("3 天");
  });

  it("內容太少：無法判斷", () => {
    const r = calibrate({ ...base, level: "high", score: 90 }, { message: "嗨", urlChecks: [] });
    expect(r.level).toBe("unknown");
  });

  it("AI 說無法判斷且沒有規則命中：維持無法判斷、分數 50", () => {
    const r = calibrate(
      { ...base, level: "unknown", score: 10, scam_type: "無法判斷" },
      { message: "這是一段看不出用途的文字內容", urlChecks: [] },
    );
    expect(r.level).toBe("unknown");
    expect(r.score).toBe(50);
  });

  it("等級由分數決定", () => {
    expect([levelFromScore(70), levelFromScore(69), levelFromScore(39)]).toEqual(["high", "caution", "low"]);
  });

  describe("官方網域安全網", () => {
    const cht = url({ url: "https://cht.tw/x/b3pqn", host: "cht.tw", registrable: "cht.tw", officialBrand: "中華電信" });
    const judgedHigh: JudgeOutput = {
      ...base,
      level: "high",
      score: 85,
      scam_type: "其他詐騙",
      verdict: "此訊息疑似詐騙，建議勿點連結。",
      reasons: [
        { text: "使用縮網址，且網址非官方域名", quote: "https://cht.tw/x/b3pqn" },
        { text: "以限時領取等語句誘導點擊", quote: "限時領取" },
      ],
      advice: ["不要點擊訊息內的任何連結"],
    };
    const msg = "親愛的中華電信客戶您好，生日禮限時領取，錯過再等一年→https://cht.tw/x/b3pqn";

    it("只要求點官方連結：分數降到 35、大致安全，移除「非官方」理由與「別點連結」建議", () => {
      const r = calibrate(judgedHigh, { message: msg, urlChecks: [cht], actions: ["click_link"] });
      expect(r.score).toBe(35);
      expect(r.level).toBe("low");
      expect(r.scamType).toBe("非詐騙");
      expect(r.reasons.some((x) => x.text.includes("非官方"))).toBe(false);
      expect(r.reasons[0].text).toContain("中華電信的官方網域");
      expect(r.advice.join("")).not.toContain("不要點擊");
      expect(r.adjustments.join("")).toContain("官方網域");
    });

    it("官方連結但要求加 LINE 或提供驗證碼：不調降", () => {
      for (const a of ["add_line", "provide_otp"]) {
        const r = calibrate(judgedHigh, { message: msg, urlChecks: [cht], actions: ["click_link", a] });
        expect(r.score).toBe(85);
        expect(r.level).toBe("high");
      }
    });

    it("同時有非官方網址：不調降", () => {
      const r = calibrate(judgedHigh, { message: msg, urlChecks: [cht, url({})], actions: ["click_link"] });
      expect(r.score).toBe(85);
    });

    const mvdis = url({
      url: "https://www.mvdis.gov.tw",
      host: "www.mvdis.gov.tw",
      registrable: "mvdis.gov.tw",
      officialBrand: "政府機關",
    });

    it("官方網站或超商繳費：繳費發生在官方網站上，照樣調降", () => {
      const fee = "【監理服務網】燃料使用費繳費期限已過，請至 https://www.mvdis.gov.tw 或超商繳納。";
      const r = calibrate(judgedHigh, { message: fee, urlChecks: [mvdis], actions: ["click_link", "pay_fee"] });
      expect(r.score).toBe(35);
      expect(r.level).toBe("low");
    });

    it("官方連結但原文要求匯款或給驗證碼（就算特徵抽取漏標）：不調降", () => {
      for (const text of [
        "燃料費逾期，請至 https://www.mvdis.gov.tw 查詢後匯款至以下帳戶",
        "燃料費逾期，請至 https://www.mvdis.gov.tw 登入後回傳簡訊驗證碼",
      ]) {
        const r = calibrate(judgedHigh, { message: text, urlChecks: [mvdis], actions: ["pay_fee"] });
        expect(r.score).toBe(85);
      }
    });
  });

  describe("電話規則", () => {
    const phone = (over: Partial<PhoneCheck>): PhoneCheck => ({ display: "0912345678", digits: "0912345678", kind: "mobile", flags: [], ...over });

    it("+165 冒用：至少 85 分高風險", () => {
      const r = calibrate({ ...base, score: 10 }, {
        message: "這裡是 165 專線，來電 +165",
        urlChecks: [],
        phoneChecks: [phone({ display: "+165", digits: "+165", kind: "special", flags: ["spoof_hotline"] })],
      });
      expect(r.score).toBeGreaterThanOrEqual(85);
      expect(r.level).toBe("high");
      expect(r.adjustments.join("")).toContain("冒用 165");
    });

    it("只輸入 +165（字數很少）：仍套用冒用規則，不回「內容太少」", () => {
      const r = calibrate({ ...base, level: "unknown", score: 50 }, {
        message: "+165",
        urlChecks: [],
        phoneChecks: [phone({ display: "+165", digits: "+165", kind: "special", flags: ["spoof_hotline"] })],
      });
      expect(r.level).toBe("high");
    });

    it("高付費語音：至少要小心", () => {
      const r = calibrate({ ...base, score: 10 }, {
        message: "中獎請回撥 0204-123-456 領取",
        urlChecks: [],
        phoneChecks: [phone({ display: "0204-123-456", digits: "0204123456", kind: "premium", flags: ["premium_rate"] })],
      });
      expect(r.score).toBe(55);
      expect(r.level).toBe("caution");
    });

    it("只有一般手機號碼：不調整分數（交給 AI 判斷）", () => {
      const r = calibrate({ ...base, score: 10 }, { message: "我的電話 0912345678", urlChecks: [], phoneChecks: [phone({})] });
      expect(r.score).toBe(10);
      expect(r.adjustments).toEqual([]);
    });

    it("官方網址＋高付費電話：官方安全網不會把分數壓回 35 以下", () => {
      const r = calibrate({ ...base, level: "high", score: 80 }, {
        message: "詳情 https://cht.tw/x/abc 或撥 0209-123-456",
        urlChecks: [url({ url: "https://cht.tw/x/abc", host: "cht.tw", registrable: "cht.tw", officialBrand: "中華電信" })],
        phoneChecks: [phone({ display: "0209-123-456", digits: "0209123456", kind: "premium", flags: ["premium_rate"] })],
        actions: ["click_link"],
      });
      expect(r.score).toBe(80);
    });

    const reported = phone({ flags: ["community_reported"], reports: { count: 3, articleIds: ["a1", "a2", "a3"] } });

    it("Cofacts 社群回報過的號碼：至少 50 分要小心，並寫出則數", () => {
      const r = calibrate({ ...base, score: 10 }, { message: "加我聊聊 0912345678", urlChecks: [], phoneChecks: [reported] });
      expect(r.score).toBe(50);
      expect(r.level).toBe("caution");
      expect(r.adjustments.join("")).toContain("0912345678（3 則）");
    });

    it("只輸入社群回報過的號碼：從「無法判斷」變成要小心", () => {
      const r = calibrate({ ...base, level: "unknown", score: 50 }, { message: "0912345678", urlChecks: [], phoneChecks: [reported] });
      expect(r.level).toBe("caution");
    });

    it("社群回報只當下限，不會調降 AI 給的高分", () => {
      const r = calibrate({ ...base, level: "high", score: 90 }, { message: "保證獲利 0912345678", urlChecks: [], phoneChecks: [reported] });
      expect(r.score).toBe(90);
    });
  });

  describe("自稱換了新號碼", () => {
    const msg = "爸，我手機換號碼了，舊的那支壞掉不用了，你先存一下這個新號碼喔。";

    it("AI 判大致安全：提高到要小心，附上打舊號碼確認的建議", () => {
      const r = calibrate({ ...base, score: 10 }, { message: msg, urlChecks: [] });
      expect(r.score).toBe(45);
      expect(r.level).toBe("caution");
      expect(r.scamType).toBe("假冒親友借錢");
      expect(r.reasons[0].quote).toContain("換號碼");
      expect(r.advice[0]).toContain("原本的號碼");
      expect(r.advice.join("")).toContain("165");
      expect(r.adjustments.join("")).toContain("新號碼");
    });

    it("新的 LINE 也算", () => {
      const r = calibrate({ ...base, score: 10 }, { message: "媽，這是我新的LINE，舊的不用了", urlChecks: [] });
      expect(r.level).toBe("caution");
    });

    it("AI 已判高風險：維持原判斷與建議", () => {
      const high: JudgeOutput = { ...base, level: "high", score: 85, advice: ["不要匯款"] };
      const r = calibrate(high, { message: `${msg}我急用，先借我五萬`, urlChecks: [] });
      expect(r.score).toBe(85);
      expect(r.advice[0]).toBe("不要匯款");
    });

    it("一般對話不觸發", () => {
      for (const text of ["我換了新工作，下週請你吃飯", "我明天換位子坐，記得提醒我"]) {
        const r = calibrate({ ...base, score: 10 }, { message: text, urlChecks: [] });
        expect(r.score).toBe(10);
      }
    });
  });
});
