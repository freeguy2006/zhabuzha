import "server-only";
import { limits } from "@/lib/config";
import { db } from "@/lib/db";
import {
  callJson,
  embedQuery,
  LlmInvalidOutputError,
  LlmUnavailableError,
  newTrace,
  readScreenshot,
  type LlmTrace,
  type Provider,
} from "@/lib/llm";
import { maskPII } from "@/lib/privacy/pii";
import { extractPhones, isPhoneOnly } from "@/lib/phone/parse";
import { attachPhoneReports } from "@/lib/phone/reports";
import type { AnalyzeStep, PhoneCheck, Report, SimilarCase } from "@/lib/types";
import { checkUrls } from "@/lib/url/check";
import { calibrate } from "./calibrate";
import { extractPrompt, judgePrompt, OCR_SYSTEM } from "./prompts";
import { featureSchema, judgeSchema, type Features, type JudgeOutput } from "./schemas";

// 讀得到 AI 但讀不出截圖內容（AI 忙碌則是 LlmUnavailableError）
export class ImageUnavailableError extends Error {
  override name = "ImageUnavailableError";
}

// AI 輸出不符合 schema（或特徵抽取時 Gemini 暫時無法使用）的替代值：特徵留空、判讀為「無法判斷」（規則校正仍照常執行）
const EMPTY_FEATURES: Features = {
  claimed_identity: "",
  channel: "unknown",
  requested_actions: [],
  tone: [],
  money_mentioned: false,
  suspicious_quotes: [],
  scam_category_guess: "無法判斷",
  summary: "",
};
const UNKNOWN_JUDGE: JudgeOutput = {
  level: "unknown",
  score: 50,
  scam_type: "無法判斷",
  verdict: "AI 這次的判讀結果格式有誤，無法判斷",
  reasons: [],
  advice: ["請稍後再試一次", "不要點訊息裡的連結、不要回撥訊息裡的電話"],
  elder_summary: "這次看不出來，請再試一次",
  elder_actions: ["等一下再試", "先不要點連結", "不確定就打165"],
};

// 只輸入電話號碼時不呼叫 AI（沒有內容可判讀），只回報電話查證結果；+165 這類冒用由規則校正提高等級
function phoneOnlyJudge(phones: PhoneCheck[]): JudgeOutput {
  const KIND: Record<PhoneCheck["kind"], string> = {
    mobile: "手機號碼",
    landline: "市內電話",
    toll_free: "免付費電話",
    premium: "高付費語音電話",
    foreign: "國外號碼",
    special: "特殊號碼",
  };
  return {
    level: "unknown",
    score: 50,
    scam_type: "無法判斷",
    verdict: "只有電話號碼，無法判斷是不是詐騙",
    reasons: phones.map((p) => ({
      text: `${p.display} 是${KIND[p.kind]}${p.reports ? `，曾出現在 ${p.reports.count} 則 Cofacts 社群查核為「含有不實訊息」的回報中` : ""}。`,
      quote: "",
    })),
    advice: [
      "把對方傳來的完整訊息或截圖貼上來，判讀會準確很多",
      "可以點下方連結，看看其他人對這個號碼的回報（第三方網站，僅供參考）",
      "不認識的號碼不要回撥，尤其是「+」開頭的國際號碼",
    ],
    elder_summary: "只有號碼，看不出來",
    elder_actions: ["貼完整訊息再查", "不要回撥陌生號碼", "不確定就打165"],
  };
}

// 前面的步驟要留給後面的時間：特徵抽取可省略，最終判讀不行
const RESERVE_MS = { ocr: 25_000, extract: 22_000 };

// skipIfUnavailable：特徵抽取只是輔助，主要與備用模型都失敗時留空繼續判讀；
// 最終判讀不可省略，失敗就回報錯誤，不假裝有結果。
async function orFallback<T>(
  p: Promise<{ data: T; provider: Provider }>,
  fallback: T,
  opts: { skipIfUnavailable?: boolean } = {},
) {
  try {
    return await p;
  } catch (e) {
    if (e instanceof LlmInvalidOutputError || (opts.skipIfUnavailable && e instanceof LlmUnavailableError)) {
      return { data: fallback, provider: "gemini" as Provider };
    }
    throw e;
  }
}

export interface AnalyzeInput {
  text: string;
  imageDataUrl?: string; // data:image/jpeg;base64,...
}

const ACTION_ZH: Record<string, string> = {
  click_link: "點連結",
  add_line: "加 LINE",
  transfer_money: "轉帳匯款",
  provide_otp: "提供驗證碼",
  provide_personal_info: "提供個資",
  buy_game_points: "購買點數",
  download_app: "下載 App",
  call_number: "回撥電話",
  pay_fee: "支付費用",
  invest: "投資",
};
const TONE_ZH: Record<string, string> = {
  urgency: "催促",
  threat: "威脅",
  lure: "利誘",
  authority: "假冒權威",
  emotional: "打感情牌",
};

// RAG 查詢句只由結構化欄位組成，並再遮蔽一次個資
function ragQuery(f: Features): string {
  const actions = f.requested_actions.map((a) => ACTION_ZH[a]).filter(Boolean).join("、");
  const tones = f.tone.map((t) => TONE_ZH[t]).filter(Boolean).join("、");
  const parts = [
    f.claimed_identity && `自稱${f.claimed_identity}`,
    actions && `要求${actions}`,
    tones && `語氣${tones}`,
    f.summary,
  ].filter(Boolean);
  return maskPII(parts.join("，")).slice(0, 400);
}

async function similarCases(f: Features) {
  if (f.scam_category_guess === "非詐騙" || f.scam_category_guess === "無法判斷") return [];
  const vector = await embedQuery(ragQuery(f));
  if (!vector) return [];
  const { data, error } = await db().rpc("match_kb_chunks", {
    query_embedding: JSON.stringify(vector),
    match_count: 3,
  });
  if (error || !data) return [];
  return (data as { title: string; content: string; similarity: number; url: string | null }[]).filter(
    (r) => r.similarity >= limits.ragMinSimilarity,
  );
}

export async function analyze(
  input: AnalyzeInput,
  onStep: (step: AnalyzeStep) => void,
  trace: LlmTrace = newTrace(limits.analyzeBudgetMs),
): Promise<{ report: Report; inputKind: "text" | "image" | "url" | "mixed" | "phone" }> {
  // 1. 讀截圖（Gemini；截圖無法遮蔽個資，介面上已提醒使用者先裁掉）
  let message = input.text.trim();
  if (input.imageDataUrl) {
    onStep("ocr");
    try {
      const ocr = await readScreenshot(input.imageDataUrl, OCR_SYSTEM, trace, RESERVE_MS.ocr);
      const parts = [
        message && `【使用者補充】\n${message}`,
        `【截圖文字】\n${ocr.transcript.trim()}`,
        ocr.image_description.trim() && `【截圖畫面描述】${ocr.image_description.trim()}`,
      ].filter(Boolean);
      message = parts.join("\n\n");
    } catch (e) {
      if (e instanceof LlmInvalidOutputError) throw new ImageUnavailableError();
      if (e instanceof LlmUnavailableError && e.reason === "empty") throw new ImageUnavailableError();
      throw e;
    }
  }
  message = message.slice(0, limits.textMaxChars * 2);
  const found = extractPhones(message);

  if (!input.imageDataUrl && isPhoneOnly(message, found)) {
    const phoneChecks = await attachPhoneReports(found);
    const cal = calibrate(phoneOnlyJudge(phoneChecks), { message, urlChecks: [], phoneChecks });
    return {
      inputKind: "phone",
      report: { ...cal, message, urlChecks: [], phoneChecks, similarCases: [], provider: "gemini" },
    };
  }

  // 2. 網址查證、社群回報號碼比對（與特徵抽取並行）
  onStep("urls");
  const urlChecksPromise = checkUrls(message);
  const phoneChecksPromise = attachPhoneReports(found);

  // 3. 特徵抽取
  onStep("extract");
  const ex = extractPrompt(message);
  const featuresRes = await orFallback(
    callJson({ model: "extract", ...ex, schema: featureSchema, schemaName: "features", trace, reserveMs: RESERVE_MS.extract }),
    EMPTY_FEATURES,
    { skipIfUnavailable: true },
  );
  const features = featuresRes.data;
  const urlChecks = await urlChecksPromise;
  const phoneChecks = await phoneChecksPromise;

  // 4. RAG：相近案例
  onStep("cases");
  const cases = await similarCases(features);

  // 5. 最終判讀
  onStep("judge");
  const jp = judgePrompt({
    message,
    features,
    urlChecks: urlChecks.map(({ host, blacklisted, flags, domainAgeDays, officialBrand }) => ({
      host,
      blacklisted,
      flags,
      domainAgeDays,
      officialBrand,
    })),
    // 號碼本身不送 AI（文字已遮蔽），只送類型與標記
    phoneChecks: phoneChecks.map(({ kind, flags }) => ({ kind, flags })),
    cases: cases.map((c) => ({ title: c.title, content: c.content })),
  });
  const judged = await orFallback(
    callJson({ model: "judge", ...jp, schema: judgeSchema, schemaName: "report", trace }),
    UNKNOWN_JUDGE,
  );

  // 6. 規則校正（優先於 AI）
  const cal = calibrate(judged.data, {
    message,
    urlChecks,
    extraQuotes: features.suspicious_quotes,
    actions: features.requested_actions,
    phoneChecks,
  });

  const provider: Provider = judged.provider;
  const similar: SimilarCase[] = cases.map((c) => ({
    title: c.title,
    source: c.url?.includes("data.gov.tw") ? "165 闢謠專區" : "詐騙手法知識卡",
    similarity: Math.round(c.similarity * 100) / 100,
  }));

  const hasText = input.text.trim().length > 0;
  const onlyUrl = hasText && !input.imageDataUrl && input.text.trim().split(/\s+/).length === 1 && urlChecks.length === 1;
  const inputKind = input.imageDataUrl ? (hasText ? "mixed" : "image") : onlyUrl ? "url" : "text";

  return {
    inputKind,
    report: { ...cal, message, urlChecks, phoneChecks, similarCases: similar, provider },
  };
}
