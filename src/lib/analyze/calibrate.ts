// 規則校正：在 AI 判讀之後執行，且優先於 AI（純函式，有單元測試）
import type { Reason, RiskLevel, UrlCheck } from "@/lib/types";
import type { JudgeOutput } from "./schemas";

export interface Calibrated {
  level: RiskLevel;
  score: number;
  scamType: string;
  verdict: string;
  reasons: Reason[];
  advice: string[];
  elderSummary: string;
  elderActions: string[];
  quotes: string[];
  adjustments: string[];
}

const squash = (s: string) => s.replace(/\s+/g, "");

// 引用句必須真的出現在原文（忽略空白差異）；回傳原文中的實際片段以便標色
export function findInMessage(message: string, quote: string): string | null {
  const q = quote.trim().replace(/^[「『"']|[」』"']$/g, "");
  if (q.length < 2) return null;
  if (message.includes(q)) return q;
  const target = squash(q);
  if (target.length < 2) return null;
  // 以去空白比對，再對回原文位置
  const map: number[] = [];
  let flat = "";
  for (let i = 0; i < message.length; i++) {
    if (!/\s/.test(message[i])) {
      map.push(i);
      flat += message[i];
    }
  }
  const at = flat.indexOf(target);
  if (at < 0) return null;
  return message.slice(map[at], map[at + target.length - 1] + 1);
}

export function levelFromScore(score: number): Exclude<RiskLevel, "unknown"> {
  if (score >= 70) return "high";
  if (score >= 40) return "caution";
  return "low";
}

const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

// 這些要求就算連結是官方的也要警覺（例如官方連結當幌子，再叫你加 LINE、打電話、匯款）
const RISKY_ACTIONS = new Set([
  "add_line",
  "transfer_money",
  "provide_otp",
  "provide_personal_info",
  "buy_game_points",
  "download_app",
  "call_number",
  "pay_fee",
  "invest",
]);
const OFFICIAL_CAP = 35;
const CONTRADICTS_OFFICIAL = /非官方|冒用|假冒|偽裝|偽冒|仿冒|假網址|釣魚|縮網址/;

export function calibrate(
  raw: JudgeOutput,
  ctx: { message: string; urlChecks: UrlCheck[]; extraQuotes?: string[]; actions?: string[] },
): Calibrated {
  const adjustments: string[] = [];
  let score = clamp(raw.score);
  let unknown = raw.level === "unknown";
  const hasContent = ctx.message.replace(/\s/g, "").length >= 6 || ctx.urlChecks.length > 0;

  if (!hasContent) {
    return {
      level: "unknown",
      score: 50,
      scamType: "無法判斷",
      verdict: "內容太少，無法判斷",
      reasons: [{ text: "訊息內容太短，沒有足夠的線索。" }],
      advice: ["請貼上完整訊息或截圖再試一次", "有疑慮請撥 165 反詐騙諮詢專線查證"],
      elderSummary: "內容太少，看不出來",
      elderActions: ["貼完整訊息再試", "不確定就打 165"],
      quotes: [],
      adjustments: [],
    };
  }

  const blacklisted = ctx.urlChecks.filter((u) => u.blacklisted);
  if (blacklisted.length > 0) {
    unknown = false;
    if (score < 95) score = 95;
    adjustments.push(`網址 ${blacklisted.map((u) => u.host).join("、")} 在 165 涉詐網站清單中`);
  }

  const impersonating = ctx.urlChecks.filter((u) => u.flags.includes("impersonation"));
  if (impersonating.length > 0) {
    unknown = false;
    if (score < 85) score = 85;
    adjustments.push(`網址 ${impersonating.map((u) => u.host).join("、")} 疑似冒用官方或知名品牌名稱`);
  }

  const young = ctx.urlChecks.filter((u) => u.flags.includes("new_domain"));
  if (young.length > 0) {
    unknown = false;
    score = clamp(Math.max(score + 15, 45));
    adjustments.push(
      `網域 ${young.map((u) => `${u.registrable}（註冊 ${u.domainAgeDays} 天）`).join("、")} 剛註冊不久`,
    );
  }

  const minorFlags = ctx.urlChecks.filter((u) =>
    u.flags.some((f) => ["suspicious_tld", "shortener", "punycode", "ip_address"].includes(f)),
  );
  if (minorFlags.length > 0 && !unknown) {
    const before = score;
    score = clamp(Math.max(score + 5, 40));
    if (score !== before) adjustments.push("網址使用高風險後綴、縮網址或 IP，提高警覺");
  }

  // 官方網域安全網：網址全都在品牌／機關的官方網域上，且沒有要求高風險動作 → 分數最多 35
  // （避免把中華電信 cht.tw 這類官方短網址當成冒名；規則只調降，不會讓有轉帳／OTP 要求的訊息變安全）
  const allOfficial =
    ctx.urlChecks.length > 0 &&
    ctx.urlChecks.every(
      (u) => u.officialBrand && !u.blacklisted && !u.flags.includes("impersonation") && !u.flags.includes("new_domain"),
    );
  const riskyAction = (ctx.actions ?? []).some((a) => RISKY_ACTIONS.has(a));
  const officialCap = allOfficial && !riskyAction && !unknown && score > OFFICIAL_CAP;
  const hosts = ctx.urlChecks.map((u) => u.host).join("、");
  const brands = [...new Set(ctx.urlChecks.map((u) => u.officialBrand))].join("、");
  if (officialCap) {
    score = OFFICIAL_CAP;
    adjustments.push(`網址 ${hosts} 是${brands}的官方網域，訊息也沒有要求轉帳、提供個資或加 LINE，已調降分數`);
  }

  // 引用句驗證：必須出現在原文，且不能長到等於把整段訊息標色
  const maxQuote = Math.max(20, Math.min(100, Math.floor(ctx.message.length * 0.6)));
  const verified = (q: string) => {
    const found = findInMessage(ctx.message, q);
    return found && found.length <= maxQuote ? found : null;
  };
  const quotes = new Set<string>();
  const rawReasons = officialCap ? raw.reasons.filter((r) => !CONTRADICTS_OFFICIAL.test(r.text)) : raw.reasons;
  const reasons: Reason[] = rawReasons.slice(0, officialCap ? 3 : 4).map((r) => {
    const found = r.quote ? verified(r.quote) : null;
    if (found) quotes.add(found);
    return found ? { text: r.text, quote: found } : { text: r.text };
  });
  if (officialCap) reasons.unshift({ text: `網址 ${hosts} 屬於${brands}的官方網域（系統已核對）。` });
  for (const q of officialCap ? [] : (ctx.extraQuotes ?? [])) {
    const found = verified(q);
    if (found) quotes.add(found);
  }

  const level: RiskLevel = unknown ? "unknown" : levelFromScore(score);
  if (unknown) score = 50;

  const advice = officialCap
    ? [
        `這個連結是${brands}的官方網域；若仍不放心，可改從官方 App 或官網自行進入查看`,
        "即使是官方連結，也不要在簡訊連結裡輸入信用卡號或簡訊驗證碼（OTP）",
        "有疑慮可撥官方客服或 165 反詐騙諮詢專線查證",
      ]
    : raw.advice.filter(Boolean).slice(0, 5);
  if (!advice.some((a) => a.includes("165"))) advice.push("仍有疑慮，請撥 165 反詐騙諮詢專線查證");

  let scamType: string = raw.scam_type;
  if (officialCap) scamType = "非詐騙";
  else if (level === "unknown") scamType = "無法判斷";
  else if (level !== "low" && (scamType === "非詐騙" || scamType === "無法判斷")) scamType = "其他詐騙";

  // 校正後等級和 AI 原本的結論不同時，改用中性結論避免前後矛盾
  let verdict = raw.verdict.trim();
  if (level !== raw.level) {
    verdict =
      level === "high"
        ? "高風險：很可能是詐騙"
        : level === "caution"
          ? "要小心：有可疑跡象"
          : level === "low"
            ? "大致安全，但仍請自行查證"
            : "無法判斷";
  }
  verdict = verdict.replace(/一定安全|絕對安全|百分之百安全/g, "大致安全");

  return {
    level,
    score,
    scamType,
    verdict,
    reasons,
    advice,
    elderSummary: officialCap ? "網址是官方的，大致安全" : raw.elder_summary.trim(),
    elderActions: officialCap
      ? ["不放心就從官方App進", "不要給密碼驗證碼", "不確定就打165"]
      : raw.elder_actions.filter(Boolean).slice(0, 3),
    quotes: [...quotes],
    adjustments,
  };
}
