// RAG 檢索冒煙測試：node --env-file=.env.local scripts/rag-smoke.mjs "查詢摘要" ["查詢2" ...]
import { createClient } from "@supabase/supabase-js";

const queries = process.argv.slice(2);
if (queries.length === 0) queries.push("自稱監理站，說有交通罰單未繳，要求點連結繳費，語氣威脅");

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, {
  auth: { persistSession: false },
});

for (const q of queries) {
  const res = await fetch(
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-2:embedContent",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY },
      body: JSON.stringify({
        content: { parts: [{ text: `task: search result | query: ${q}` }] },
        output_dimensionality: 768,
      }),
      signal: AbortSignal.timeout(20000),
    },
  );
  if (!res.ok) throw new Error(`embed HTTP ${res.status}`);
  const { embedding } = await res.json();
  const { data, error } = await db.rpc("match_kb_chunks", {
    query_embedding: JSON.stringify(embedding.values),
    match_count: 3,
  });
  if (error) throw error;
  console.log(`查詢：${q}`);
  for (const r of data) console.log(`  ${r.similarity.toFixed(3)}  ${r.title}`);
}
