import "server-only";
import { limits } from "@/lib/config";
import { db } from "@/lib/db";
import {
  callJson,
  embedQuery,
  LlmInvalidOutputError,
  LlmUnavailableError,
  readScreenshot,
  type Provider,
} from "@/lib/llm";
import { maskPII } from "@/lib/privacy/pii";
import type { AnalyzeStep, Report, SimilarCase } from "@/lib/types";
import { checkUrls } from "@/lib/url/check";
import { calibrate } from "./calibrate";
import { extractPrompt, judgePrompt, OCR_SYSTEM } from "./prompts";
import { featureSchema, judgeSchema, type Features, type JudgeOutput } from "./schemas";

export class ImageUnavailableError extends Error {
  override name = "ImageUnavailableError";
}

// AI 輸出不符合 schema 時的替代值：特徵留空、判讀為「無法判斷」（規則校正仍照常執行）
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

async function orFallback<T>(p: Promise<{ data: T; provider: Provider }>, fallback: T) {
  try {
    return await p;
  } catch (e) {
    if (e instanceof LlmInvalidOutputError) return { data: fallback, provider: "gemini" as Provider };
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
): Promise<{ report: Report; inputKind: "text" | "image" | "url" | "mixed" }> {
  // 1. 讀截圖（只用 Groq；失敗不送 Gemini）
  let message = input.text.trim();
  if (input.imageDataUrl) {
    onStep("ocr");
    try {
      const ocr = await readScreenshot(input.imageDataUrl, OCR_SYSTEM);
      const parts = [
        message && `【使用者補充】\n${message}`,
        `【截圖文字】\n${ocr.transcript.trim()}`,
        ocr.image_description.trim() && `【截圖畫面描述】${ocr.image_description.trim()}`,
      ].filter(Boolean);
      message = parts.join("\n\n");
    } catch (e) {
      if (e instanceof LlmUnavailableError || e instanceof LlmInvalidOutputError) throw new ImageUnavailableError();
      throw e;
    }
  }
  message = message.slice(0, limits.textMaxChars * 2);

  // 2. 網址查證（與特徵抽取並行）
  onStep("urls");
  const urlChecksPromise = checkUrls(message);

  // 3. 特徵抽取
  onStep("extract");
  const ex = extractPrompt(message);
  const featuresRes = await orFallback(
    callJson({ model: "extract", ...ex, schema: featureSchema, schemaName: "features" }),
    EMPTY_FEATURES,
  );
  const features = featuresRes.data;
  const urlChecks = await urlChecksPromise;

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
    cases: cases.map((c) => ({ title: c.title, content: c.content })),
  });
  const judged = await orFallback(
    callJson({ model: "judge", ...jp, schema: judgeSchema, schemaName: "report" }),
    UNKNOWN_JUDGE,
  );

  // 6. 規則校正（優先於 AI）
  const cal = calibrate(judged.data, {
    message,
    urlChecks,
    extraQuotes: features.suspicious_quotes,
    actions: features.requested_actions,
  });

  const provider: Provider =
    featuresRes.provider === "gemini" || judged.provider === "gemini" ? "gemini" : "groq";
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
    report: { ...cal, message, urlChecks, similarCases: similar, provider },
  };
}
