import { fileURLToPath } from "node:url";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

// 除錯用：確認「AI 服務暫時忙碌或今日額度已滿」背後真正的錯誤。
//   npm run diagnose:sim   模擬各種 Gemini 錯誤（不連網、不耗額度）
//   npm run diagnose       真的呼叫 Gemini，記錄每一次呼叫的狀態碼（會耗額度，和正式站共用）
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "server-only": fileURLToPath(new URL("./scripts/eval/empty.ts", import.meta.url)),
    },
  },
  test: {
    setupFiles: ["scripts/eval/swap-model.ts"],
    include: ["scripts/diagnose/*.diag.ts"],
    env: loadEnv("development", process.cwd(), ""),
    testTimeout: 30 * 60 * 1000,
    disableConsoleIntercept: true,
  },
});
