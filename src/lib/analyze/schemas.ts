import { z } from "zod";

// 詐騙類型（對應知識卡）；同時是最終報告的 scamType
export const SCAM_TYPES = [
  "網路購物詐騙",
  "假買家釣魚",
  "假投資",
  "假交友投資",
  "假交友徵婚",
  "色情應召詐財",
  "釣魚簡訊（假冒政府）",
  "釣魚（假冒物流）",
  "假中獎／點數到期",
  "解除分期付款",
  "假冒檢警",
  "假冒親友借錢",
  "假求職打工",
  "假借貸",
  "社群假抽獎",
  "假客服帳號異常",
  "其他詐騙",
  "非詐騙",
  "無法判斷",
] as const;

export const featureSchema = z.object({
  claimed_identity: z.string().describe("對方自稱的身分或機構，沒有就空字串"),
  channel: z.enum(["sms", "line", "social_post", "email", "phone_call", "web", "other", "unknown"]),
  requested_actions: z.array(
    z.enum([
      "click_link",
      "add_line",
      "transfer_money",
      "provide_otp",
      "provide_personal_info",
      "buy_game_points",
      "download_app",
      "call_number",
      "pay_fee",
      "invest",
      "none",
      "other",
    ]),
  ),
  tone: z.array(z.enum(["urgency", "threat", "lure", "authority", "emotional", "normal"])),
  money_mentioned: z.boolean(),
  suspicious_quotes: z.array(z.string()).describe("從原文逐字複製的可疑句子，最多 5 句"),
  scam_category_guess: z.enum(SCAM_TYPES),
  summary: z.string().describe("一句話描述手法，不得包含任何姓名、電話、帳號、網址"),
});
export type Features = z.infer<typeof featureSchema>;

export const judgeSchema = z.object({
  level: z.enum(["high", "caution", "low", "unknown"]),
  score: z.number().int(),
  scam_type: z.enum(SCAM_TYPES),
  verdict: z.string().describe("一句話結論，30 字以內"),
  reasons: z.array(
    z.object({
      text: z.string().describe("判斷理由，一句話"),
      quote: z.string().describe("支持這個理由、從原文逐字複製的句子；沒有就空字串"),
    }),
  ),
  advice: z.array(z.string()).describe("3 到 5 個具體建議步驟"),
  elder_summary: z.string().describe("給長輩的一句話，口語、20 字以內"),
  elder_actions: z.array(z.string()).describe("給長輩的三件事，每件 12 字以內"),
});
export type JudgeOutput = z.infer<typeof judgeSchema>;
