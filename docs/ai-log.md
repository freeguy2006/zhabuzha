# AI 使用紀錄

本專案依課程規定，記錄所有由生成式 AI 協助的部分。開發主要使用 Claude Code（Claude Opus 5.5）。

| 日期 | 任務 | 給 AI 的需求（摘要） | AI 產出 | 使用者驗收 |
|---|---|---|---|---|
| 2026-12-09 | 規劃 | 把期末發想「AI 詐騙訊息判讀員」做成真的可用的 app，先 MVP；先不要動手，不斷提問直到方案詳盡 | 8 輪需求訪談，整理成開發計畫與任務清單 T01～T31 | 使用者逐題選擇（模型、登入、隱私、名稱等皆由使用者決定） |
| 2026-12-09 | T03 | 建 GitHub 公開 repo（MIT）、Next.js 骨架、專案規則 | Next.js 16 骨架、CLAUDE.md、README、LICENSE、.env.example、首頁占位 | 待驗收 |
| 2026-12-09 | T04 | 建 Supabase 專案與資料表（RLS） | migration：scam_domains、kb_documents/kb_chunks（pgvector 768）、rate_limits、usage_stats；全部開 RLS、收回公開角色權限 | 待驗收 |
| 2026-12-09 | T05 | 匯入 165 涉詐網址並每日更新 | 資料庫內 http 下載 CSV、正規化（去 www、小寫）、去重；pg_cron 每日 03:30；首次匯入 105,882 個網域 | 待驗收 |
| 2026-12-09 | T06 | RAG 知識庫 | 18 張詐騙手法知識卡（AI 依公開資料改寫，見 data/kb/cards.json 註明）＋ 89 篇 165 闢謠文章；匯入腳本 scripts/ingest-kb.mjs（gemini-embedding-2，768 維） | 已匯入 125 塊；冒煙測試 4 題第一名皆正確（相似度 0.81–0.85） |
| 2026-12-09 | T08–T12 | 判讀後端：Turnstile、IP 限流、讀截圖、網址查證、特徵抽取＋RAG＋判讀、Gemini 備援與遮蔽個資 | src/lib（config、guard、url、llm、analyze）、/api/analyze（NDJSON 串流進度）、/api/chat；規則校正與 27 個單元測試 | 本機實測：假罰單簡訊 90 分高風險、截圖 85 分、家人訊息 5 分、出貨通知 12 分；發現並修正截圖網址被換行切斷的問題 |
