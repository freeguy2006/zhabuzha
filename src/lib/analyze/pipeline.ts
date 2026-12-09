import "server-only";
import { limits } from "@/lib/config";
import { db } from "@/lib/db";
import { callJson, embedQuery, LlmUnavailableError, readScreenshot, type Provider } from "@/lib/llm";
import { maskPII } from "@/lib/privacy/pii";
import type { AnalyzeStep, Report, SimilarCase } from "@/lib/types";
import { checkUrls } from "@/lib/url/check";
import { calibrate } from "./calibrate";
import { extractPrompt, judgePrompt, OCR_SYSTEM } from "./prompts";
import { featureSchema, judgeSchema, type Features } from "./schemas";

export class ImageUnavailableError extends Error {}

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
  if (f.scam_category_guess === "非詐騙") return [];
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
      if (e instanceof LlmUnavailableError) throw new ImageUnavailableError();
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
  const featuresRes = await callJson({ model: "extract", ...ex, schema: featureSchema, schemaName: "features" });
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
    urlChecks: urlChecks.map(({ host, blacklisted, flags, domainAgeDays }) => ({
      host,
      blacklisted,
      flags,
      domainAgeDays,
    })),
    cases: cases.map((c) => ({ title: c.title, content: c.content })),
  });
  const judged = await callJson({ model: "judge", ...jp, schema: judgeSchema, schemaName: "report" });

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
