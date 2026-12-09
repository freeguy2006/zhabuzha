// 規則校正：在 AI 判讀之後執行，且優先於 AI（純函式，有單元測試）
import type { BlacklistSource, PhoneCheck, Reason, RiskLevel, UrlCheck } from "@/lib/types";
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

const SOURCE_NAME: Record<BlacklistSource, string> = {
  "165": "警政署 165 涉詐網站清單",
  moda: "數位發展部詐騙網域清單",
};

// 這些要求就算連結是官方的也要警覺（例如官方連結當幌子，再叫你加 LINE、打電話、匯款）。
// 「繳費」不在其中：網址全是官方網域時，繳費發生在官方網站或超商，風險在網站本身；
// 匯款到個人帳戶由 transfer_money 與下面的文字檢查擋下。
const RISKY_ACTIONS = new Set([
  "add_line",
  "transfer_money",
  "provide_otp",
  "provide_personal_info",
  "buy_game_points",
  "download_app",
  "call_number",
  "invest",
]);
// 特徵抽取可能漏標，原文出現這些字眼也不套用官方安全網
const RISKY_TEXT = /匯款|轉帳|轉入|ATM|提款機|監管帳戶|安全帳戶|驗證碼|OTP|加.{0,6}(LINE|Line|line|賴)|LINE\s*ID/;
const OFFICIAL_CAP = 35;
const CONTRADICTS_OFFICIAL = /非官方|冒用|假冒|偽裝|偽冒|仿冒|假網址|釣魚|縮網址/;

// 自稱換了新號碼／新 LINE：「猜猜我是誰」詐騙常見的第一步（還沒開口借錢），至少「要小心」
const NEW_CONTACT = /我.{0,8}?(換了?|改了?|新的?)(手機)?(號碼|門號|手機|電話|LINE|Line|line|賴)/;
const NEW_CONTACT_FLOOR = 45;
const COMMUNITY_FLOOR = 50;

export function calibrate(
  raw: JudgeOutput,
  ctx: { message: string; urlChecks: UrlCheck[]; extraQuotes?: string[]; actions?: string[]; phoneChecks?: PhoneCheck[] },
): Calibrated {
  const adjustments: string[] = [];
  let score = clamp(raw.score);
  let unknown = raw.level === "unknown";
  const hasContent =
    ctx.message.replace(/\s/g, "").length >= 6 || ctx.urlChecks.length > 0 || (ctx.phoneChecks?.length ?? 0) > 0;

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
    const lists = [...new Set(blacklisted.flatMap((u): BlacklistSource[] => u.blacklistSources ?? ["165"]))].map((s) => SOURCE_NAME[s]);
    adjustments.push(`網址 ${blacklisted.map((u) => u.host).join("、")} 在${lists.join("與")}中`);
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

  const phones = ctx.phoneChecks ?? [];
  const spoofed = phones.filter((p) => p.flags.includes("spoof_hotline"));
  if (spoofed.length > 0) {
    unknown = false;
    if (score < 85) score = 85;
    adjustments.push(`號碼 ${spoofed.map((p) => p.display).join("、")} 冒用 165／110：這兩個專線不會用「+」開頭的號碼聯絡你`);
  }
  const premium = phones.filter((p) => p.flags.includes("premium_rate"));
  if (premium.length > 0) {
    unknown = false;
    if (score < 55) score = 55;
    adjustments.push(`號碼 ${premium.map((p) => p.display).join("、")} 是高付費語音電話，回撥會被收取高額費用`);
  }

  // Cofacts 社群回報：號碼出現在查核為「含有不實訊息」的回報中。不實的可能是訊息本身（例如假的「這支電話別接」警告），
  // 不一定是號碼有問題，所以只拉到「要小心」，並請使用者點連結看查核內容
  const reported = phones.filter((p) => p.flags.includes("community_reported"));
  if (reported.length > 0) {
    unknown = false;
    if (score < COMMUNITY_FLOOR) score = COMMUNITY_FLOOR;
    adjustments.push(
      `號碼 ${reported.map((p) => `${p.display}（${p.reports?.count ?? 1} 則）`).join("、")} 出現在 Cofacts 社群查核為「含有不實訊息」的回報中`,
    );
  }

  const newContact = NEW_CONTACT.exec(ctx.message);
  const newContactRaised = newContact !== null && score < NEW_CONTACT_FLOOR;
  if (newContactRaised) {
    unknown = false;
    score = NEW_CONTACT_FLOOR;
    adjustments.push("對方自稱換了新號碼或新帳號，這是「猜猜我是誰」詐騙常見的第一步");
  }

  // 官方網域安全網：網址全都在品牌／機關的官方網域上，且沒有要求高風險動作 → 分數最多 35
  // （避免把中華電信 cht.tw 這類官方短網址當成冒名；規則只調降，不會讓有轉帳／OTP 要求的訊息變安全）
  const allOfficial =
    ctx.urlChecks.length > 0 &&
    ctx.urlChecks.every(
      (u) => u.officialBrand && !u.blacklisted && !u.flags.includes("impersonation") && !u.flags.includes("new_domain"),
    );
  const riskyAction = (ctx.actions ?? []).some((a) => RISKY_ACTIONS.has(a)) || RISKY_TEXT.test(ctx.message);
  const phoneRisk = spoofed.length > 0 || premium.length > 0 || reported.length > 0;
  const officialCap = allOfficial && !riskyAction && !newContact && !phoneRisk && !unknown && score > OFFICIAL_CAP;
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
  const reasons: Reason[] = rawReasons.slice(0, officialCap || newContactRaised ? 3 : 4).map((r) => {
    const found = r.quote ? verified(r.quote) : null;
    if (found) quotes.add(found);
    return found ? { text: r.text, quote: found } : { text: r.text };
  });
  if (officialCap) reasons.unshift({ text: `網址 ${hosts} 屬於${brands}的官方網域（系統已核對）。` });
  if (newContactRaised && newContact) {
    const found = verified(newContact[0]);
    if (found) quotes.add(found);
    const text = "自稱換了新號碼或新帳號：詐騙集團常先這樣取得信任，過幾天再以急用為由借錢。";
    reasons.unshift(found ? { text, quote: found } : { text });
  }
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
    : newContactRaised
      ? [
          "先用原本的號碼打回去，或問其他家人，確認是不是本人",
          "確認之前，先不要存新號碼、不要加新的 LINE",
          "對方之後若開口借錢或要你匯款，幾乎可以確定是詐騙",
        ]
      : raw.advice.filter(Boolean).slice(0, 5);
  if (!advice.some((a) => a.includes("165"))) advice.push("仍有疑慮，請撥 165 反詐騙諮詢專線查證");

  let scamType: string = raw.scam_type;
  if (officialCap) scamType = "非詐騙";
  else if (newContactRaised && (scamType === "非詐騙" || scamType === "無法判斷")) scamType = "假冒親友借錢";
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
    elderSummary: officialCap
      ? "網址是官方的，大致安全"
      : newContactRaised
        ? "先打舊號碼，確認是不是本人"
        : raw.elder_summary.trim(),
    elderActions: officialCap
      ? ["不放心就從官方App進", "不要給密碼驗證碼", "不確定就打165"]
      : newContactRaised
        ? ["打舊號碼問本人", "先不要存新號碼", "不確定就打165"]
        : raw.elder_actions.filter(Boolean).slice(0, 3),
    quotes: [...quotes],
    adjustments,
  };
}
