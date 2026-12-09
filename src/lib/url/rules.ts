// 冒名網域與可疑網址規則（純函式，不連網）
import type { UrlFlag } from "@/lib/types";
import type { ParsedUrl } from "./parse";

// 品牌／機關關鍵字 → 官方可註冊網域
// ugc=true：平台上任何人都能建立帳號或頁面（LINE、Facebook、Google 表單…），網域是真的也不代表內容可信，
// 所以只用來判斷「冒名」，不當作「官方保證」。
interface Official {
  name: string;
  keywords: string[];
  domains: string[];
  ugc?: boolean;
}
const OFFICIAL: Official[] = [
  // gov.taipei：臺北市政府與所屬機關（例：water.gov.taipei 臺北自來水事業處），.taipei 由臺北市政府管理、gov.taipei 不開放一般註冊
  { name: "政府機關", keywords: ["gov"], domains: ["gov.tw", "gov.taipei"] },
  { name: "監理服務網", keywords: ["mvdis", "thb", "motc"], domains: ["gov.tw"] },
  { name: "財政部", keywords: ["etax", "ntbt", "mof"], domains: ["gov.tw"] },
  { name: "健保署", keywords: ["nhi"], domains: ["gov.tw"] },
  { name: "警政署", keywords: ["npa", "cib", "police"], domains: ["gov.tw"] },
  { name: "遠通電收", keywords: ["etc", "fetc"], domains: ["fetc.net.tw"] },
  { name: "中華郵政", keywords: ["post", "chunghwapost"], domains: ["post.gov.tw"] },
  { name: "台電", keywords: ["taipower"], domains: ["taipower.com.tw"] },
  // 中華電信官方短網址為 cht.tw/x/…（另有 emome.net、hamimall.com.tw）
  {
    name: "中華電信",
    keywords: ["cht", "hinet", "chunghwa", "emome", "hami", "hamimall"],
    domains: ["cht.com.tw", "cht.tw", "hinet.net", "emome.net", "hamimall.com.tw"],
  },
  { name: "7-ELEVEN", keywords: ["7-11", "711", "ibon", "myship"], domains: ["7-11.com.tw", "ibon.com.tw", "pcsc.com.tw"] },
  { name: "全家", keywords: ["familymart", "famiport"], domains: ["family.com.tw"] },
  { name: "蝦皮", keywords: ["shopee"], domains: ["shopee.tw", "shopee.com"] },
  { name: "momo", keywords: ["momo"], domains: ["momoshop.com.tw"] },
  { name: "PChome", keywords: ["pchome"], domains: ["pchome.com.tw"] },
  { name: "露天", keywords: ["ruten"], domains: ["ruten.com.tw"] },
  { name: "LINE", keywords: ["line"], domains: ["line.me", "line.biz", "naver.jp", "lin.ee"], ugc: true },
  {
    name: "Meta",
    keywords: ["facebook", "meta", "instagram"],
    domains: ["facebook.com", "meta.com", "instagram.com", "fb.com"],
    ugc: true,
  },
  { name: "Apple", keywords: ["apple", "icloud"], domains: ["apple.com", "icloud.com"], ugc: true },
  { name: "Google", keywords: ["google"], domains: ["google.com", "google.com.tw", "goo.gl"], ugc: true },
  { name: "PayPal", keywords: ["paypal"], domains: ["paypal.com"], ugc: true },
  { name: "街口支付", keywords: ["jkos"], domains: ["jkos.com"] },
  { name: "中國信託", keywords: ["ctbc"], domains: ["ctbcbank.com"] },
  { name: "國泰", keywords: ["cathay"], domains: ["cathaybk.com.tw", "cathay-ins.com.tw", "cathaysec.com.tw"] },
  { name: "玉山銀行", keywords: ["esun"], domains: ["esunbank.com", "esunbank.com.tw"] },
  { name: "富邦", keywords: ["fubon"], domains: ["fubon.com", "taipeifubon.com.tw"] },
  { name: "台新銀行", keywords: ["taishin"], domains: ["taishinbank.com.tw"] },
  { name: "兆豐銀行", keywords: ["megabank"], domains: ["megabank.com.tw"] },
  { name: "土地銀行", keywords: ["landbank"], domains: ["landbank.com.tw"] },
  { name: "第一銀行", keywords: ["firstbank"], domains: ["firstbank.com.tw"] },
  { name: "永豐銀行", keywords: ["sinopac"], domains: ["sinopac.com"] },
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
    if (!isOn(p, o.domains)) return o.keywords[0];
  }
  return null;
}

function isOn(p: ParsedUrl, domains: string[]) {
  return domains.some((d) => p.registrable === d || p.host === d || p.host.endsWith(`.${d}`));
}

// 網址確實在某品牌／機關的官方網域上（排除任何人都能建立內容的平台），回傳名稱
export function officialBrand(p: ParsedUrl): string | null {
  if (p.isIp) return null;
  if (p.host.split(".").some((l) => l.startsWith("xn--"))) return null;
  const hit = OFFICIAL.find((o) => !o.ugc && isOn(p, o.domains));
  return hit ? hit.name : null;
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
