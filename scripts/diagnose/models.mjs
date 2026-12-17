// 列出這把金鑰可用的 Gemini 文字模型，並各試一次小請求（文字＋結構化輸出），看狀態碼與速度。
//   node --env-file=.env.local scripts/diagnose/models.mjs [模型名稱 ...]
// 沒給名稱時只列出清單，不耗額度。
const key = process.env.GEMINI_API_KEY?.trim();
if (!key) throw new Error("缺少 GEMINI_API_KEY");
const base = "https://generativelanguage.googleapis.com/v1beta";
const headers = { "Content-Type": "application/json", "x-goog-api-key": key };
const names = process.argv.slice(2);

if (names.length === 0) {
  const { models = [] } = await (await fetch(`${base}/models?pageSize=200`, { headers })).json();
  for (const m of models.filter((m) => m.supportedGenerationMethods?.includes("generateContent")))
    console.log(m.name.replace("models/", "").padEnd(48), m.displayName);
}
for (const name of names) {
  const started = Date.now();
  let line;
  try {
    const res = await fetch(`${base}/models/${name}:generateContent`, {
      method: "POST",
      headers,
      signal: AbortSignal.timeout(30_000),
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: "這則訊息是詐騙嗎：您的包裹地址有誤，請點連結更新" }] }],
        generationConfig: {
          responseMimeType: "application/json",
          responseJsonSchema: { type: "object", properties: { scam: { type: "boolean" } }, required: ["scam"] },
        },
      }),
    });
    const b = await res.json();
    const quota = b.error?.details?.flatMap((d) => d.violations ?? []).map((v) => `${v.quotaId}=${v.quotaValue ?? "0"}`);
    line = `${res.status} ${res.ok ? b.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("").replace(/\s+/g, " ") : b.error?.status} ${b.modelVersion ?? ""} ${[...new Set(quota ?? [])].join(", ")}`;
  } catch (e) {
    line = e.name;
  }
  console.log(name.padEnd(40), `${((Date.now() - started) / 1000).toFixed(1)}s`, line);
}
