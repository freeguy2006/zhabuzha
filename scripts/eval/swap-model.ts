import { models } from "@/lib/config";

// 評測與診斷時換模型，不必改正式設定（向量模型不變）：
//   EVAL_MODEL=某模型   主要與備用都換成它，用來評測新的候選模型
//   EVAL_MAIN=某模型    只換主要模型；填一個已下架的型號，就能實測備用模型有沒有接手
const { EVAL_MODEL, EVAL_MAIN } = process.env;
if (EVAL_MODEL || EVAL_MAIN) {
  const original = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    if (typeof input !== "string") return original(input, init);
    const url = input.replace(/models\/([^/:]+):generateContent/, (_, m: string) => {
      const next = EVAL_MODEL ?? (m === models.backup ? m : EVAL_MAIN);
      return `models/${next}:generateContent`;
    });
    return original(url, init);
  };
}
