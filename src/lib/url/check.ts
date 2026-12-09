import "server-only";
import { limits } from "@/lib/config";
import { db } from "@/lib/db";
import type { UrlCheck } from "@/lib/types";
import { domainCandidates, extractUrls } from "./parse";
import { officialBrand, urlFlags } from "./rules";

// 只查 165 黑名單與 RDAP 註冊資料；絕不連線到可疑網址本身
export async function checkUrls(text: string): Promise<UrlCheck[]> {
  const parsed = extractUrls(text, 6);
  if (parsed.length === 0) return [];

  const allCandidates = [...new Set(parsed.flatMap((p) => (p.isIp ? [] : domainCandidates(p.host))))];
  const hits = new Set<string>();
  if (allCandidates.length > 0) {
    const { data, error } = await db().from("scam_domains").select("domain").in("domain", allCandidates);
    if (error) throw new Error(`黑名單查詢失敗：${error.message}`);
    for (const r of data ?? []) hits.add(r.domain as string);
  }

  const ages = await Promise.all(parsed.map((p) => (p.isIp ? undefined : domainAgeDays(p.registrable))));

  return parsed.map((p, i) => {
    const match = p.isIp ? undefined : domainCandidates(p.host).find((c) => hits.has(c));
    const flags = urlFlags(p);
    const age = ages[i];
    if (age !== undefined && age < 30) flags.push("new_domain");
    return {
      url: p.url,
      host: p.host,
      registrable: p.registrable,
      blacklisted: Boolean(match),
      blacklistMatch: match,
      flags,
      domainAgeDays: age,
      officialBrand: officialBrand(p) ?? undefined,
    };
  });
}

// RDAP（rdap.org 會轉到各網域註冊局）；查不到、逾時都回 undefined，不影響判讀
async function domainAgeDays(domain: string): Promise<number | undefined> {
  try {
    const res = await fetch(`https://rdap.org/domain/${encodeURIComponent(domain)}`, {
      headers: { Accept: "application/rdap+json" },
      signal: AbortSignal.timeout(limits.rdapTimeoutMs),
      redirect: "follow",
    });
    if (!res.ok) return undefined;
    const data = (await res.json()) as { events?: { eventAction?: string; eventDate?: string }[] };
    const reg = data.events?.find((e) => e.eventAction === "registration")?.eventDate;
    if (!reg) return undefined;
    const days = Math.floor((Date.now() - new Date(reg).getTime()) / 86_400_000);
    return Number.isFinite(days) && days >= 0 ? days : undefined;
  } catch {
    return undefined;
  }
}
