# 安全審查紀錄（T25）

日期：2026-12-10　範圍：整個 repo、Supabase 資料庫設定、正式站回應標頭　執行：Claude Code（AI），使用者驗收

## 檢查結果

| 項目 | 結果 | 說明 |
|---|---|---|
| 金鑰外洩 | 通過 | git 歷史（所有分支）掃描 Gemini、Supabase、Sentry、Turnstile 金鑰格式：沒有。repo 只追蹤 `.env.example`；`NEXT_PUBLIC_` 只用於可公開的值（Supabase 網址、Turnstile site key、Sentry DSN） |
| 套件漏洞 | 通過 | `npm audit --omit=dev`：0 個；正式依賴皆固定版本 |
| 資料庫權限 | 通過 | 6 張表全開 RLS、訪客角色（anon、authenticated）沒有任何表權限；兩個函式為 security invoker、固定 search_path、訪客不能執行。Supabase 安全建議只剩「RLS 開了沒有政策」（刻意設計：只有伺服器能存取） |
| 資料保存 | 通過 | IP 雜湊每日 04:00 刪除 3 天前的資料（與隱私權政策一致）；訊息原文與截圖不落地 |
| SSRF | 通過 | 系統不連線使用者提供的網址；只連固定主機（Gemini、Supabase、rdap.org、Cloudflare），網域參數有編碼 |
| XSS | 通過 | 沒有渲染使用者提供的 HTML（唯一的 `dangerouslySetInnerHTML` 是固定字串）；外部連結參數皆編碼，使用者訊息裡的網址只顯示文字、不做成連結 |
| IP 偽造 | 通過 | Vercel 會覆寫 `x-forwarded-for`（官方文件），用戶端無法偽造 |
| 錯誤訊息 | 通過 | 回給前端的都是固定文字；log 與 Sentry 只記錯誤類型，不含訊息內容 |

## 發現並修正

| 問題 | 風險 | 修正 |
|---|---|---|
| 追問 API 不經人機驗證，前文完全由用戶端提供 | 任何人可自編前文，把追問 API 當免費 AI 代理，耗光 Gemini 免費額度，讓正常使用者無法判讀 | 判讀成功時簽發「追問憑證」（HMAC，綁定報告摘要，12 小時到期）；追問必須附憑證，前文被改過就拒絕；每份報告 5 題改由伺服器計數 |
| 訊息裡的 `</message>` 可提早結束分隔標記 | 詐騙者可在訊息裡夾帶假的「系統指令」影響判讀（規則校正仍在 AI 之後，影響有限） | 使用者內容裡的 `<message>`／`</message>` 換成全形角括號 |
| 沒有安全標頭 | 網站可被嵌入 iframe（點擊劫持）等 | 加上 CSP（frame-ancestors、object-src、base-uri、form-action）、X-Frame-Options、nosniff、Referrer-Policy、Permissions-Policy、HSTS |
| IPv6 以完整位址計算每日次數 | IPv6 使用者通常分到一整段 /64，換位址即可繞過每日次數 | IPv6 以 /64 網段計算 |

新增 9 個單元測試（共 100）。本機實測：正常追問成功；竄改前文、沒有憑證皆被拒；第 6 題被拒；回應帶有全部安全標頭。

## 已知限制（沒有修）

- CSP 沒有限制 script：用 nonce 的嚴格 CSP 需要每頁動態渲染，和本專案的 Cache Components 衝突。因為沒有渲染使用者 HTML，風險低。
- 截圖會原圖送 Gemini（無法遮蔽），由介面提醒使用者先裁掉個資（使用者已決定）。
- 每日次數以 IP 計，使用大量 IP 的攻擊者仍可多次判讀；每次判讀都要通過 Cloudflare Turnstile。
- 模型判讀可能被精心設計的訊息誤導；黑名單、冒名網域等規則校正在 AI 之後執行且優先，作為保底。
