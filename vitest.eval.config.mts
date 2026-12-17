import { fileURLToPath } from "node:url";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

// 評測：直接呼叫判讀流程（不經 API、不佔每日次數、不寫統計），會真的呼叫 Gemini。
// 執行：npm run eval；只跑部分案例：EVAL_IDS=E1,F4 npm run eval
// 一輪約 50 次 Gemini 請求，和正式站共用免費額度。
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // server-only 在 Node 直接執行時會丟錯，評測時換成空模組
      "server-only": fileURLToPath(new URL("./scripts/eval/empty.ts", import.meta.url)),
    },
  },
  test: {
    setupFiles: ["scripts/eval/swap-model.ts"],
    include: ["scripts/eval/*.eval.ts"],
    env: loadEnv("development", process.cwd(), ""),
    testTimeout: 60 * 60 * 1000,
  },
});
