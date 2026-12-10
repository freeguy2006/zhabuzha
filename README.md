# 詐不詐

> 丟進一則可疑訊息，幾秒內告訴你風險多高、可疑在哪、接下來該怎麼做。

**本服務非 165 反詐騙諮詢專線或任何政府機關的官方產品，判讀結果僅供參考。有疑慮請撥 165。**

## 功能（開發中）

- 一格輸入：文字、截圖、網址、電話號碼都可以
- 風險四級（高風險／要小心／大致安全／無法判斷）＋ 0～100 分儀表，可疑句標色
- 查證：165 與數位發展部涉詐網址、冒名網域規則、網域註冊年齡、電話號碼規則與 Cofacts 社群回報號碼、165 闢謠文章比對（RAG）
- 追問對話、長輩友善模式（大字、簡化報告、一鍵撥 165、傳給家人、朗讀）
- 隱私優先：訪客訊息判讀完即丟，不存原文與截圖
- 選用 Google 登入：判讀結果存進「我的紀錄」（不含原文、遮蔽個資），每日次數較多；可立即刪除帳號與全部紀錄

## 技術

Next.js 16 · TypeScript · Tailwind CSS · Supabase（Postgres、pgvector、Auth）· Vercel · Google Gemini · Sentry

## 本機開發

```bash
npm install
cp .env.example .env.local   # 填入自己的金鑰
npm run dev
```

## 資料來源

- 165 反詐騙諮詢專線＿遭停止解析涉詐網站（政府資料開放平臺）
- 數位發展部數位產業署聲請詐騙網域名稱停止解析網址清單（政府資料開放平臺）
- 165 詐騙闢謠專區（政府資料開放平臺）

以上資料依「政府資料開放授權條款－第 1 版」使用。

- Cofacts 真的假的開放資料（Hugging Face：Cofacts/line-msg-fact-check-tw）：本編輯資料取自「Cofacts 真的假的」訊息回報機器人與查證協作社群，採 CC BY-SA 4.0 授權提供。若欲補充資訊請訪問 Cofacts LINE bot https://line.me/ti/p/@cofacts 。
  本專案只從中整理出「社群回報號碼表」（詐騙方的手機與國外號碼、出現次數、文章編號；不收市話與受害者欄位的號碼），存在資料庫、不放進 repo；整理後的號碼表同樣以 CC BY-SA 4.0 授權。匯入方式見 `scripts/import-cofacts-phones.mjs`。本專案與 Cofacts 沒有合作關係。

## 授權

MIT License。本專案在 AI（Claude）協助下開發，紀錄見 [docs/ai-log.md](docs/ai-log.md)。
