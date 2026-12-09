// RAG 知識庫匯入（T06）
// 來源：① 165 詐騙闢謠專區 CSV（政府資料開放平臺 #38262）② data/kb/cards.json 詐騙手法知識卡
// 用法：
//   node --env-file=.env.local scripts/ingest-kb.mjs            # 實際匯入
//   node scripts/ingest-kb.mjs --dry-run                        # 只切塊、不呼叫任何 API
// 需要的環境變數：NEXT_PUBLIC_SUPABASE_URL、SUPABASE_SECRET_KEY、GEMINI_API_KEY
// 可重複執行：同一篇（source + title）會覆蓋舊的切塊。

import { readFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";

const RUMOR_CSV_URL =
  "https://opdadm.moi.gov.tw/api/v1/no-auth/resource/api/dataset/4F4DF9A5-DF4C-4EE8-A50D-869347D38D9E/resource/E1C0F5CC-8C95-4758-87D9-2419C70511C2/download";
const RUMOR_SOURCE = "165闢謠專區";
const RUMOR_URL = "https://data.gov.tw/dataset/38262";
const EMBED_MODEL = "gemini-embedding-2";
const EMBED_DIM = 768;
const CHUNK_MAX = 500;
const BATCH = 50;

const dryRun = process.argv.includes("--dry-run");

// --- CSV（RFC 4180：支援引號內逗號與換行）---
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ""));
}

function cleanText(s) {
  return s
    .replace(/ /g, " ")
    .replace(/[ \t]+/g, " ")
    .split("\n")
    .map((l) => l.trim())
    .filter((l, i, arr) => l !== "" || (i > 0 && arr[i - 1] !== ""))
    .join("\n")
    .trim();
}

// 依段落累積到 CHUNK_MAX 字；單段過長再硬切
export function chunkText(text, max = CHUNK_MAX) {
  const paras = text.split(/\n+/).map((p) => p.trim()).filter(Boolean);
  const chunks = [];
  let cur = "";
  for (const p of paras) {
    const pieces = p.length > max ? p.match(new RegExp(`.{1,${max}}`, "gs")) : [p];
    for (const piece of pieces) {
      if (cur && cur.length + piece.length + 1 > max) {
        chunks.push(cur);
        cur = piece;
      } else cur = cur ? `${cur}\n${piece}` : piece;
    }
  }
  if (cur) chunks.push(cur);
  return chunks;
}

async function loadRumors() {
  const res = await fetch(RUMOR_CSV_URL);
  if (!res.ok) throw new Error(`下載闢謠 CSV 失敗：HTTP ${res.status}`);
  const text = (await res.text()).replace(/^﻿/, "");
  const [header, ...rows] = parseCsv(text);
  const idx = (name) => header.indexOf(name);
  const [iTitle, iDate, iBody] = [idx("標題"), idx("發佈時間"), idx("發佈內容")];
  if ([iTitle, iDate, iBody].includes(-1)) throw new Error(`CSV 欄位變了：${header.join(",")}`);
  return rows
    .map((r) => ({
      source: RUMOR_SOURCE,
      title: r[iTitle].trim(),
      url: RUMOR_URL,
      published_at: (r[iDate].match(/(\d{4})\/(\d{2})\/(\d{2})/) || []).slice(1).join("-") || null,
      content: cleanText(r[iBody]),
    }))
    .filter((d) => d.title && d.content.length >= 15);
}

async function loadCards() {
  const json = JSON.parse(await readFile(new URL("../data/kb/cards.json", import.meta.url), "utf8"));
  return json.cards.map((c) => ({
    source: json.source,
    title: c.title,
    url: json.references[0],
    published_at: null,
    content: cleanText(c.content),
  }));
}

async function embedBatch(texts, apiKey, attempt = 0) {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${EMBED_MODEL}:batchEmbedContents`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        requests: texts.map((t) => ({
          model: `models/${EMBED_MODEL}`,
          content: { parts: [{ text: t }] },
          output_dimensionality: EMBED_DIM,
        })),
      }),
    },
  );
  if (res.status === 429 && attempt < 5) {
    const wait = 2 ** attempt * 5000;
    console.log(`  被限流，${wait / 1000} 秒後重試…`);
    await new Promise((r) => setTimeout(r, wait));
    return embedBatch(texts, apiKey, attempt + 1);
  }
  if (!res.ok) throw new Error(`Gemini embedding 失敗：HTTP ${res.status} ${await res.text()}`);
  const data = await res.json();
  return data.embeddings.map((e) => e.values);
}

async function main() {
  const docs = [...(await loadRumors()), ...(await loadCards())];
  const items = docs.flatMap((d) =>
    chunkText(d.content).map((chunk, i) => ({ doc: d, chunk_index: i, content: chunk })),
  );
  console.log(`文件 ${docs.length} 篇，切成 ${items.length} 塊`);
  const lens = items.map((x) => x.content.length).sort((a, b) => a - b);
  console.log(`切塊字數 最短/中位/最長：${lens[0]}/${lens[lens.length >> 1]}/${lens.at(-1)}`);
  if (dryRun) return;

  const { NEXT_PUBLIC_SUPABASE_URL: url, SUPABASE_SECRET_KEY: secret, GEMINI_API_KEY: geminiKey } =
    process.env;
  if (!url || !secret || !geminiKey) throw new Error("缺少環境變數，請檢查 .env.local");
  const db = createClient(url, secret, { auth: { persistSession: false } });

  // 1. 向量化（文件用 title/text 前綴，查詢端用 task 前綴）
  for (let i = 0; i < items.length; i += BATCH) {
    const slice = items.slice(i, i + BATCH);
    const vectors = await embedBatch(
      slice.map((x) => `title: ${x.doc.title} | text: ${x.content}`),
      geminiKey,
    );
    slice.forEach((x, j) => (x.embedding = vectors[j]));
    console.log(`  向量化 ${Math.min(i + BATCH, items.length)}/${items.length}`);
  }

  // 2. 寫入：upsert 文件 → 刪舊切塊 → 插新切塊
  for (const d of docs) {
    const { data: row, error } = await db
      .from("kb_documents")
      .upsert(
        { source: d.source, title: d.title, url: d.url, published_at: d.published_at },
        { onConflict: "source,title" },
      )
      .select("id")
      .single();
    if (error) throw error;
    const { error: delErr } = await db.from("kb_chunks").delete().eq("document_id", row.id);
    if (delErr) throw delErr;
    const chunks = items
      .filter((x) => x.doc === d)
      .map((x) => ({
        document_id: row.id,
        chunk_index: x.chunk_index,
        content: x.content,
        embedding: JSON.stringify(x.embedding),
      }));
    const { error: insErr } = await db.from("kb_chunks").insert(chunks);
    if (insErr) throw insErr;
  }
  console.log("匯入完成");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
