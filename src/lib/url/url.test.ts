import { describe, expect, it } from "vitest";
import { domainCandidates, extractUrls, registrableDomain } from "./parse";
import { impersonatedBrand, officialBrand, urlFlags } from "./rules";

describe("extractUrls", () => {
  it("抓出有協定與無協定的網址，並去掉 www 與結尾標點", () => {
    const urls = extractUrls("請點 https://mvdis.pstdcon.top/pay?id=1。或到 www.Shopee-TW.vip 領取！");
    expect(urls.map((u) => u.host)).toEqual(["mvdis.pstdcon.top", "shopee-tw.vip"]);
  });

  it("中文緊貼網址也能抓到", () => {
    expect(extractUrls("網址reurl.cc/abc123請盡快")[0]?.host).toBe("reurl.cc");
  });

  it("接回截圖中被換行切斷的網址", () => {
    const urls = extractUrls("請點選以下網址繳納：https:\n//mvdis.pstdcon\n.top/\n13:41");
    expect(urls.map((u) => u.host)).toEqual(["mvdis.pstdcon.top"]);
  });

  it("中文換行不會被誤接", () => {
    expect(extractUrls("請到 shopee.tw\n確認訂單").map((u) => u.host)).toEqual(["shopee.tw"]);
  });

  it("不把檔名當網址", () => {
    expect(extractUrls("請看 photo.jpg 與 report.pdf")).toHaveLength(0);
  });

  it("不把社群帳號名稱當網址，有協定才接受少見後綴", () => {
    expect(extractUrls("giovanma.machadop9 9小時\njohn.doe 留言")).toHaveLength(0);
    expect(extractUrls("點 https://promo.machadop/x").map((u) => u.host)).toEqual(["promo.machadop"]);
    expect(extractUrls("官網 apple.com.tw 與 gift-free.shop").map((u) => u.host)).toEqual(["apple.com.tw", "gift-free.shop"]);
  });

  it("IP 網址", () => {
    const [u] = extractUrls("登入 http://203.0.113.5/login");
    expect(u.isIp).toBe(true);
    expect(urlFlags(u)).toContain("ip_address");
  });
});

describe("registrableDomain / domainCandidates", () => {
  it("處理 .com.tw 等二層後綴", () => {
    expect(registrableDomain("www.abc.com.tw")).toBe("abc.com.tw");
    expect(registrableDomain("a.b.example.top")).toBe("example.top");
  });
  it("候選清單由子網域往上到可註冊網域", () => {
    expect(domainCandidates("un.word1018.shop")).toEqual(["un.word1018.shop", "word1018.shop"]);
  });
});

describe("冒名與可疑規則", () => {
  const flagsOf = (s: string) => urlFlags(extractUrls(s)[0]);

  it("假監理站網址判為冒名＋可疑 TLD", () => {
    expect(flagsOf("https://mvdis.pstdcon.top/")).toEqual(
      expect.arrayContaining(["impersonation", "suspicious_tld"]),
    );
  });

  it("官方網域不誤判", () => {
    for (const s of ["https://www.mvdis.gov.tw/", "https://shopee.tw/", "https://line.me/R/ti/p/x", "https://www.taipower.com.tw"]) {
      expect(impersonatedBrand(extractUrls(s)[0])).toBeNull();
    }
  });

  it("短關鍵字不因 online、postman 誤判", () => {
    expect(impersonatedBrand(extractUrls("https://postman.com")[0])).toBeNull();
    expect(impersonatedBrand(extractUrls("https://shop.online")[0])).toBeNull();
  });

  it("line-tw.vip、gov-tw.top 判為冒名", () => {
    expect(impersonatedBrand(extractUrls("line-tw.vip")[0])).toBe("line");
    expect(impersonatedBrand(extractUrls("gov-tw.top")[0])).toBe("gov");
  });

  it("縮網址與 punycode", () => {
    expect(flagsOf("https://bit.ly/3abc")).toContain("shortener");
    expect(flagsOf("http://xn--fiq228c.com")).toContain("punycode");
  });
});

describe("官方網域", () => {
  const first = (s: string) => extractUrls(s)[0];

  it("中華電信官方短網址 cht.tw 不算冒名，且標為官方", () => {
    const u = first("錯過再等一年→https://cht.tw/x/b3pqn");
    expect(urlFlags(u)).not.toContain("impersonation");
    expect(officialBrand(u)).toBe("中華電信");
  });

  it("仿冒中華電信的網域仍判冒名、不標官方", () => {
    for (const s of ["https://cht-tw.top/gift", "https://cht.tw.gift-899.com/x"]) {
      const u = first(s);
      expect(urlFlags(u)).toContain("impersonation");
      expect(officialBrand(u)).toBeNull();
    }
  });

  it("政府網域標為官方", () => {
    expect(officialBrand(first("https://www.mvdis.gov.tw/m3-emv-trn/"))).toBe("政府機關");
  });

  it("臺北市政府的 gov.taipei 不算冒名，且標為官方（驗證集 V12 發現）", () => {
    const u = first("停水範圍請見 https://www.water.gov.taipei");
    expect(urlFlags(u)).not.toContain("impersonation");
    expect(officialBrand(u)).toBe("政府機關");
  });

  it("仿冒 gov.taipei 的網域仍判冒名", () => {
    for (const s of ["https://water-gov-taipei.top/pay", "https://gov.taipei.water-bill.cc/x"]) {
      const u = first(s);
      expect(urlFlags(u)).toContain("impersonation");
      expect(officialBrand(u)).toBeNull();
    }
  });

  it("任何人都能建立內容的平台（LINE、Google）不當作官方保證", () => {
    expect(officialBrand(first("https://line.me/ti/p/abc123"))).toBeNull();
    expect(officialBrand(first("https://forms.google.com/x"))).toBeNull();
  });
});
