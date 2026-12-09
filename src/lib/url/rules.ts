// 冒名網域與可疑網址規則（純函式，不連網）
import type { UrlFlag } from "@/lib/types";
import type { ParsedUrl } from "./parse";

// 品牌／機關關鍵字 → 官方可註冊網域
const OFFICIAL: { keywords: string[]; domains: string[] }[] = [
  { keywords: ["gov"], domains: ["gov.tw"] },
  { keywords: ["mvdis", "thb", "motc"], domains: ["gov.tw"] },
  { keywords: ["etax", "ntbt", "mof"], domains: ["gov.tw"] },
  { keywords: ["nhi"], domains: ["gov.tw"] },
  { keywords: ["npa", "cib", "police"], domains: ["gov.tw"] },
  { keywords: ["etc", "fetc"], domains: ["fetc.net.tw"] },
  { keywords: ["post", "chunghwapost"], domains: ["post.gov.tw"] },
  { keywords: ["taipower"], domains: ["taipower.com.tw"] },
  { keywords: ["cht", "hinet", "chunghwa"], domains: ["cht.com.tw", "hinet.net"] },
  { keywords: ["7-11", "711", "ibon", "myship"], domains: ["7-11.com.tw", "ibon.com.tw", "pcsc.com.tw"] },
  { keywords: ["familymart", "famiport"], domains: ["family.com.tw"] },
  { keywords: ["shopee"], domains: ["shopee.tw", "shopee.com"] },
  { keywords: ["momo"], domains: ["momoshop.com.tw"] },
  { keywords: ["pchome"], domains: ["pchome.com.tw"] },
  { keywords: ["ruten"], domains: ["ruten.com.tw"] },
  { keywords: ["line"], domains: ["line.me", "line.biz", "naver.jp"] },
  { keywords: ["facebook", "meta", "instagram"], domains: ["facebook.com", "meta.com", "instagram.com", "fb.com"] },
  { keywords: ["apple", "icloud"], domains: ["apple.com", "icloud.com"] },
  { keywords: ["google"], domains: ["google.com", "google.com.tw", "goo.gl"] },
  { keywords: ["paypal"], domains: ["paypal.com"] },
  { keywords: ["jkos"], domains: ["jkos.com"] },
  { keywords: ["ctbc"], domains: ["ctbcbank.com"] },
  { keywords: ["cathay"], domains: ["cathaybk.com.tw", "cathay-ins.com.tw", "cathaysec.com.tw"] },
  { keywords: ["esun"], domains: ["esunbank.com", "esunbank.com.tw"] },
  { keywords: ["fubon"], domains: ["fubon.com", "taipeifubon.com.tw"] },
  { keywords: ["taishin"], domains: ["taishinbank.com.tw"] },
  { keywords: ["megabank"], domains: ["megabank.com.tw"] },
  { keywords: ["landbank"], domains: ["landbank.com.tw"] },
  { keywords: ["firstbank"], domains: ["firstbank.com.tw"] },
  { keywords: ["sinopac"], domains: ["sinopac.com"] },
];

const SUSPICIOUS_TLDS = new Set([
  "top", "xyz", "cc", "icu", "shop", "vip", "buzz", "cyou", "sbs", "cfd", "click", "lol",
  "online", "site", "store", "fun", "live", "work", "rest", "bond", "monster", "today", "win",
]);

const SHORTENERS = new Set([
  "bit.ly", "reurl.cc", "tinyurl.com", "lihi.cc", "lihi1.com", "lihi2.com", "lihi3.com",
  "pse.is", "t.co", "is.gd", "ppt.cc", "shorturl.at", "cutt.ly", "rb.gy", "s.id", "ow.ly",
]);

function hostTokens(host: string): string[] {
  return host.split(/[.\-]/).filter(Boolean);
}

export function impersonatedBrand(p: ParsedUrl): string | null {
  if (p.isIp) return null;
  const tokens = hostTokens(p.host);
  for (const o of OFFICIAL) {
    // 短關鍵字（line、post、gov…）必須是完整片段，避免 online、postman 這類誤判；
    // 5 字以上的關鍵字（mvdis、shopee…）只要片段中包含即可（例：mvdisgov）
    const hit = o.keywords.some((k) =>
      k.includes("-")
        ? p.host.includes(k)
        : tokens.some((t) => t === k || (k.length >= 5 && t.includes(k))),
    );
    if (!hit) continue;
    const official = o.domains.some((d) => p.registrable === d || p.host === d || p.host.endsWith(`.${d}`));
    if (!official) return o.keywords[0];
  }
  return null;
}

export function urlFlags(p: ParsedUrl): UrlFlag[] {
  const flags: UrlFlag[] = [];
  if (p.isIp) flags.push("ip_address");
  if (impersonatedBrand(p)) flags.push("impersonation");
  const tld = p.host.split(".").pop() ?? "";
  if (SUSPICIOUS_TLDS.has(tld)) flags.push("suspicious_tld");
  if (SHORTENERS.has(p.registrable) || SHORTENERS.has(p.host)) flags.push("shortener");
  if (p.host.split(".").some((l) => l.startsWith("xn--"))) flags.push("punycode");
  return flags;
}
