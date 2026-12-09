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
| 2026-12-09 | T13–T17 | 前端：單一輸入框（文字／貼上或拖曳截圖／網址）、Turnstile、進度步驟、報告頁（儀表、標色、理由、建議、網址查證、相似案例）、追問 5 題、長輩模式、隱私權政策／使用條款／關於 | src/components（Checker、ReportView、RiskGauge、HighlightedMessage、FollowUp、ElderMode、Turnstile、LegalPage）、瀏覽器端圖片壓縮（去 EXIF）、可疑句區間合併（含單元測試）、介面文字集中於 i18n | 瀏覽器實測：假罰單 90 分、假冒親友借錢（長輩模式）高風險、Threads 截圖 55 分；發現並修正：追問回答過長且把 165 名稱寫錯（收緊 prompt）、把社群帳號名稱誤當網址（裸網域改為只認常見後綴，34 個單元測試） |
| 2026-12-09 | T19 | PWA：manifest、圖示、Android「分享到詐不詐」 | app/manifest.ts、public/sw.js（只暫存分享內容於本機，讀出即刪，不經伺服器）、圖示產生腳本 | 瀏覽器模擬分享：內容正確帶入、網址列與本機暫存已清除 |
| 2026-12-09 | T18 | Sentry 崩潰監控（不送個資） | @sentry/nextjs 11（固定版本）：瀏覽器與伺服器設定、global-error 頁、API 錯誤只回報錯誤類型；dataCollection 全部關閉、beforeSend／beforeBreadcrumb 過濾（不送請求本文、查詢字串、console，外連網址只留網域，錯誤訊息遮蔽個資，含單元測試）；未設定 DSN 時不啟用 | 37 個單元測試通過、production build 成功；使用者建立 Sentry 專案與 Turnstile widget 後實測：伺服器端與瀏覽器端測試事件皆送達；正式站假驗證碼被拒、真實判讀成功（假冒郵局 90 分） |
| 2026-12-09 | M1 驗收修正 | 使用者手機實測：中華電信官方生日禮簡訊（cht.tw 短網址）被誤判高風險 85 分 | 原因：官方網域清單缺 cht.tw，規則判為冒名並強制 ≥85。修正：查證後補上中華電信官方網域（cht.tw、emome.net、hamimall.com.tw）；新增「官方網域」標記（排除 LINE、Google 等任何人都能建立內容的平台），判讀提示詞說明官方網域；校正加安全網：網址全為官方網域且未要求加 LINE／轉帳／OTP／個資時分數最多 35；7 個新單元測試（共 44） | 同一則簡訊改判大致安全 20 分；仿冒 cht-tw.top 仍為高風險 90 分 |
