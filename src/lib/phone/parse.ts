// 從訊息中找出電話號碼並分類（純函式，有單元測試）。
// 只做規則判斷，不連線查詢任何網站；網友回報由使用者自己點連結查看。
import type { PhoneCheck, PhoneFlag, PhoneKind } from "@/lib/types";

// 「+」開頭的國際格式，或 0 開頭的國內格式；前後不能緊接數字或英文字母（避免切到帳號、身分證）
const PHONE_RE = /(?<![\dA-Za-z+])(?:\+\s?\d[\d\s()-]{1,18}\d|\(?0\d{1,3}\)?[\s-]?\d{2,4}[\s-]?\d{3,4})(?![\dA-Za-z])/g;

// 0204、0208、0209：高付費語音資訊服務（回撥會被收取高額費用）
const PREMIUM = /^020[489]\d{6}$/;
const TOLL_FREE = /^080[09]\d{6}$/;
const MOBILE = /^09\d{8}$/;
// 國內市話（含區碼）：02 是 10 碼；04 是 9 或 10 碼（台中、南投 10 碼，彰化 9 碼）；03、05～08 是 9 碼
// （020x 是特殊號碼，另外處理）。長度不對的多半是公文字號、證號，不是電話。
const LANDLINE = /^(?:02\d{8}|04\d{7,8}|0[35678]\d{7})$/;

export interface PhoneMatch {
  check: PhoneCheck;
  index: number; // 在原文中的起點（含）
  end: number; // 終點（不含）
}

// 找出所有號碼（含重複）與位置；Cofacts 匯入要看號碼前後文字判斷是誰的號碼
export function findPhones(text: string): PhoneMatch[] {
  const out: PhoneMatch[] = [];
  for (const m of text.matchAll(PHONE_RE)) {
    const check = classify(m[0].trim());
    if (check) out.push({ check, index: m.index, end: m.index + m[0].length });
  }
  return out;
}

export function extractPhones(text: string, max = 5): PhoneCheck[] {
  const out: PhoneCheck[] = [];
  const seen = new Set<string>();
  for (const { check } of findPhones(text)) {
    if (seen.has(check.digits)) continue;
    seen.add(check.digits);
    out.push(check);
    if (out.length >= max) break;
  }
  return out;
}

export function classify(raw: string): PhoneCheck | null {
  // 「+0912…」：國碼不會是 0，多半是「截圖+姓名+電話」這種把 + 當連接符號的寫法，當國內號碼處理
  const plus = raw.startsWith("+") && !/^\+\s?0/.test(raw);
  const digits = raw.replace(/\D/g, "");
  const flags: PhoneFlag[] = [];

  if (plus) {
    // +165、+110：165／110 不會用「+」開頭的號碼聯絡民眾，是冒用
    if (digits === "165" || digits === "110") {
      return { display: raw, digits: `+${digits}`, kind: "special", flags: ["spoof_hotline"] };
    }
    if (digits.startsWith("886")) {
      const national = `0${digits.slice(3).replace(/^0/, "")}`;
      flags.push("intl_display");
      if (MOBILE.test(national)) return { display: raw, digits: national, kind: "mobile", flags };
      if (LANDLINE.test(national)) {
        flags.push("intl_landline");
        return { display: raw, digits: national, kind: "landline", flags };
      }
      return null;
    }
    if (digits.length < 8 || digits.length > 15) return null;
    return { display: raw, digits: `+${digits}`, kind: "foreign", flags: ["foreign_country"] };
  }

  let kind: PhoneKind;
  if (MOBILE.test(digits)) kind = "mobile";
  else if (TOLL_FREE.test(digits)) kind = "toll_free";
  else if (PREMIUM.test(digits)) {
    kind = "premium";
    flags.push("premium_rate");
  } else if (digits.startsWith("020")) return null;
  else if (LANDLINE.test(digits)) kind = "landline";
  else return null;
  return { display: raw, digits, kind, flags };
}

// 訊息是否只有電話號碼（加上空白、標點）：這種情況不呼叫 AI，直接回報電話查證結果
export function isPhoneOnly(text: string, phones: PhoneCheck[]): boolean {
  if (phones.length === 0) return false;
  let rest = text;
  for (const p of phones) rest = rest.split(p.display).join(" ");
  return rest.replace(/[\s,，、;；:：/|]/g, "").length === 0;
}
