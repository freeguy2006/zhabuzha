// 從文字中抽出網址並正規化主機名稱（純函式，不連網）

// 常見的二層公共後綴；不在清單中的一律取最後兩段當可註冊網域
const MULTI_PART_SUFFIXES = new Set([
  "com.tw", "net.tw", "org.tw", "edu.tw", "gov.tw", "idv.tw", "game.tw", "ebiz.tw", "club.tw",
  "com.hk", "com.cn", "com.sg", "com.my", "co.jp", "co.uk", "co.kr", "com.au", "co.nz",
  "com.vn", "com.ph", "co.th", "co.id",
]);

// 抓 http(s)://... 或「看起來像網域」的字串（含路徑），允許中文前後文
const URL_RE =
  /\b(?:https?:\/\/)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,24}|xn--[a-z0-9-]{2,59})(?![a-z0-9-])(?::\d{2,5})?(?:\/[^\s<>"'，。、；！？）)\]]*)?/gi;
const IP_URL_RE = /\bhttps?:\/\/(?:\d{1,3}\.){3}\d{1,3}(?::\d{2,5})?(?:\/[^\s<>"'，。]*)?/gi;

// 檔名、版本號這類不是網址的常見誤判
const NOT_TLD = new Set(["jpg", "jpeg", "png", "gif", "pdf", "doc", "docx", "txt", "mp4", "exe", "apk", "zip"]);

// 沒寫 http(s):// 的「裸網域」只認常見後綴（兩碼國碼一律接受），避免把 user.name 這類帳號名稱當網址
const KNOWN_TLDS = new Set([
  "com", "net", "org", "edu", "gov", "mil", "int", "info", "biz", "name", "pro", "mobi", "asia", "tel",
  "travel", "jobs", "app", "dev", "page", "cloud", "tech", "site", "online", "store", "shop", "top",
  "xyz", "icu", "vip", "buzz", "cyou", "sbs", "cfd", "click", "lol", "fun", "live", "work", "rest",
  "bond", "monster", "today", "win", "club", "link", "space", "website", "world", "life", "news",
  "blog", "email", "group", "team", "network", "digital", "agency", "services", "support", "center",
  "company", "global", "media", "one", "plus", "money", "finance", "bank", "loan", "loans", "credit",
  "cash", "fit", "art", "design", "games", "game", "bet", "casino", "poker", "wang", "ltd", "ink", "run",
  "tools", "zone", "ren", "mom", "men", "date", "party", "review", "stream", "download", "racing",
  "science", "trade", "webcam", "kim", "vin", "best", "beauty", "hair", "skin", "makeup", "quest",
  "autos", "boats", "homes", "motorcycles", "yachts", "help", "host", "press", "social", "chat",
  "market", "markets", "exchange", "trading", "investments", "capital", "fund", "gold", "gift",
  "gifts", "deals", "sale", "express", "delivery", "parts", "post", "school", "studio", "video",
]);

export interface ParsedUrl {
  url: string;
  host: string;
  registrable: string;
  isIp: boolean;
}

export function registrableDomain(host: string): string {
  const parts = host.split(".");
  if (parts.length <= 2) return host;
  const lastTwo = parts.slice(-2).join(".");
  if (MULTI_PART_SUFFIXES.has(lastTwo)) return parts.slice(-3).join(".");
  return lastTwo;
}

export function normalizeHost(raw: string): string | null {
  try {
    const u = new URL(/^https?:\/\//i.test(raw) ? raw : `http://${raw}`);
    let host = u.hostname.toLowerCase().replace(/\.$/, "");
    if (host.startsWith("www.")) host = host.slice(4);
    return host || null;
  } catch {
    return null;
  }
}

// 截圖裡的網址常被換行切斷（https: / //abc / .top/），抽網址前先把跨行的英數片段接回
export function repairBrokenUrls(text: string): string {
  return text.replace(/([A-Za-z0-9./:%?=&_#-])[ \t]*\r?\n[ \t]*(?=[A-Za-z0-9./%?=&_#-])/g, "$1");
}

export function extractUrls(text: string, max = 10): ParsedUrl[] {
  const found = new Map<string, ParsedUrl>();
  const joined = repairBrokenUrls(text);
  const candidates = [...(joined.match(IP_URL_RE) ?? []), ...(joined.match(URL_RE) ?? [])];
  for (const raw of candidates) {
    const cleaned = raw.replace(/[.,;:!?]+$/, "");
    const host = normalizeHost(cleaned);
    if (!host) continue;
    const isIp = /^(\d{1,3}\.){3}\d{1,3}$/.test(host);
    const tld = host.split(".").pop() ?? "";
    if (!isIp && NOT_TLD.has(tld)) continue;
    if (!isIp && /^\d+$/.test(tld)) continue;
    const hasScheme = /^https?:\/\//i.test(cleaned);
    if (!isIp && !hasScheme && !(tld.length === 2 || tld.startsWith("xn--") || KNOWN_TLDS.has(tld))) continue;
    const key = host;
    if (!found.has(key)) {
      found.set(key, { url: cleaned, host, registrable: isIp ? host : registrableDomain(host), isIp });
    }
    if (found.size >= max) break;
  }
  return [...found.values()];
}

// 查黑名單用：主機本身＋往上每一層，直到可註冊網域
export function domainCandidates(host: string): string[] {
  const reg = registrableDomain(host);
  const out: string[] = [];
  let cur = host;
  while (true) {
    out.push(cur);
    if (cur === reg || !cur.includes(".")) break;
    cur = cur.slice(cur.indexOf(".") + 1);
  }
  return out;
}
