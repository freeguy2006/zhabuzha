// Cofacts 開放資料 →「社群回報號碼表」（Supabase phone_reports）
//
// 資料：Hugging Face「Cofacts/line-msg-fact-check-tw」（CC BY-SA 4.0，需登入並同意 Cofacts 資料使用者協議後下載）
//   放到 data/cofacts/（此資料夾不進 git）：
//     categories.csv.zip、article_categories.csv.zip、article_replies.csv.zip、articles.csv.zip
//   .zip 或解壓後的 .csv 都可以（.zip 需要 unzip 指令：Git Bash 內建；在 PowerShell 執行請先解壓縮）。
//
// 用法：
//   node scripts/import-cofacts-phones.mjs --dry-run                 # 只彙整並印出統計，不寫資料庫
//   （Node 會提示 MODULE_TYPELESS_PACKAGE_JSON，可加 --disable-warning=MODULE_TYPELESS_PACKAGE_JSON 隱藏）
//   node scripts/import-cofacts-phones.mjs --dry-run --categories    # 列出 Cofacts 的分類，決定要不要用分類篩選
//   node --env-file=.env.local scripts/import-cofacts-phones.mjs     # 寫入 Supabase（需要 NEXT_PUBLIC_SUPABASE_URL、SUPABASE_SECRET_KEY）
//
// 可重複執行：同一支號碼會更新次數；已被設為 hidden（當事人申請移除）的號碼不會被改回來。
// 只存號碼、次數、Cofacts 文章編號與日期，不存任何訊息原文。
// 只收「詐騙方」的手機與國外號碼（規則見 src/lib/phone/cofacts.ts 開頭說明），不收市話與受害者欄位的號碼。

import { spawn } from "node:child_process";
import { createReadStream, existsSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { createCofactsAggregator, createCsvRecordParser } from "../src/lib/phone/cofacts.ts";
import { findPhones } from "../src/lib/phone/parse.ts";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const listCategories = args.includes("--categories");
const dirArg = args.indexOf("--dir");
const DIR = dirArg >= 0 ? args[dirArg + 1] : "data/cofacts";

// 只採計標題符合這個規則的 Cofacts 分類（詐騙相關）。執行 --categories 看實際分類後再調整。
const CATEGORY_RE = /詐騙|詐欺/;
const BATCH = 500;

function open(name) {
  const csv = join(DIR, `${name}.csv`);
  const zip = join(DIR, `${name}.csv.zip`);
  if (existsSync(csv)) return createReadStream(csv);
  if (existsSync(zip)) {
    const child = spawn("unzip", ["-p", zip], { stdio: ["ignore", "pipe", "inherit"] });
    child.on("error", () => {
      console.error(`無法執行 unzip，請先把 ${zip} 解壓縮成 ${csv}`);
      process.exit(1);
    });
    return child.stdout;
  }
  console.error(`找不到 ${csv} 或 ${zip}`);
  process.exit(1);
}

async function readCsv(name, onRecord) {
  const stream = open(name);
  stream.setEncoding("utf8"); // 處理 UTF-8 多位元組字被切在兩段之間的情況
  let n = 0;
  const p = createCsvRecordParser((rec) => {
    n++;
    onRecord(rec);
  });
  for await (const chunk of stream) p.push(chunk);
  p.end();
  console.log(`  ${name}: ${n.toLocaleString()} 列`);
}

async function main() {
  console.log(`讀取 ${DIR}`);

  const categories = [];
  await readCsv("categories", (r) => categories.push({ id: r.id, title: r.title }));
  if (listCategories) {
    for (const c of categories) console.log(`  ${CATEGORY_RE.test(c.title) ? "★" : " "} ${c.id}  ${c.title}`);
    console.log("★ = 目前會採計的分類（CATEGORY_RE）");
  }
  const picked = categories.filter((c) => CATEGORY_RE.test(c.title));
  const categoryIds = picked.length > 0 ? new Set(picked.map((c) => c.id)) : undefined;
  console.log(categoryIds ? `只採計分類：${picked.map((c) => c.title).join("、")}` : "沒有符合的分類，採計全部文章");

  const agg = createCofactsAggregator({ find: findPhones, categoryIds });
  if (categoryIds) await readCsv("article_categories", (r) => agg.addArticleCategory(r));
  await readCsv("article_replies", (r) => agg.addArticleReply(r));
  await readCsv("articles", (r) => agg.addArticle(r));

  const rows = agg.result();
  const s = agg.stats();
  console.log(
    `不實回報 ${s.rumorArticles.toLocaleString()} 則、正確回報 ${s.notRumorArticles.toLocaleString()} 則` +
      (categoryIds ? `、分類內 ${s.categoryArticles.toLocaleString()} 則` : "") +
      `；含號碼並採計 ${s.articlesUsed.toLocaleString()} 則，略過號碼清單 ${s.skippedLists} 則`,
  );
  const byKind = rows.reduce((m, r) => ((m[r.kind] = (m[r.kind] ?? 0) + 1), m), {});
  const d = s.dropped;
  console.log(`略過的號碼（次）：市話等不收 ${d.kind}、受害者欄位 ${d.victim}、手機沒有聯絡字眼 ${d.no_cue}、國外號碼長度不對 ${d.length}`);
  console.log(`號碼 ${rows.length.toLocaleString()} 支：${JSON.stringify(byKind)}`);
  console.log(`出現 2 則以上：${rows.filter((r) => r.rumor_count >= 2).length.toLocaleString()} 支`);

  if (dryRun) {
    console.log("--dry-run：不寫入資料庫");
    return;
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) {
    console.error("缺少 NEXT_PUBLIC_SUPABASE_URL 或 SUPABASE_SECRET_KEY（用 node --env-file=.env.local 執行）");
    process.exit(1);
  }
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const importedAt = new Date().toISOString();
  for (let i = 0; i < rows.length; i += BATCH) {
    const batch = rows.slice(i, i + BATCH).map((r) => ({ ...r, imported_at: importedAt }));
    const { error } = await db.from("phone_reports").upsert(batch, { onConflict: "digits" });
    if (error) {
      console.error(`寫入失敗：${error.message}`);
      process.exit(1);
    }
  }
  console.log(`已寫入 ${rows.length.toLocaleString()} 支號碼`);
}

await main();
