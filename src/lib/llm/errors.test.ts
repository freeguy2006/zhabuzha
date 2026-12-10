import { describe, expect, it } from "vitest";
import { LlmInvalidOutputError, LlmUnavailableError, llmConfigErrorStatus } from "./errors";

describe("llmConfigErrorStatus", () => {
  it("金鑰或模型設定錯誤回傳狀態碼", () => {
    expect(llmConfigErrorStatus(new LlmUnavailableError("Gemini HTTP 400"))).toBe("400");
    expect(llmConfigErrorStatus(new LlmUnavailableError("Gemini HTTP 403"))).toBe("403");
    expect(llmConfigErrorStatus(new LlmUnavailableError("Gemini HTTP 404"))).toBe("404");
  });

  it("暫時忙碌、逾時、空內容不算設定錯誤", () => {
    expect(llmConfigErrorStatus(new LlmUnavailableError("Gemini HTTP 429"))).toBeNull();
    expect(llmConfigErrorStatus(new LlmUnavailableError("Gemini HTTP 503"))).toBeNull();
    expect(llmConfigErrorStatus(new LlmUnavailableError("Gemini 逾時或連線失敗"))).toBeNull();
    expect(llmConfigErrorStatus(new LlmUnavailableError("Gemini 回傳空內容"))).toBeNull();
  });

  it("其他錯誤型別回傳 null", () => {
    expect(llmConfigErrorStatus(new LlmInvalidOutputError("Gemini HTTP 400"))).toBeNull();
    expect(llmConfigErrorStatus(new Error("Gemini HTTP 400"))).toBeNull();
    expect(llmConfigErrorStatus("Gemini HTTP 400")).toBeNull();
  });
});
