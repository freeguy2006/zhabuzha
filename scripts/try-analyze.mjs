// 手動測試判讀 API：
//   node scripts/try-analyze.mjs --text "訊息內容" [--base http://localhost:3000] [--out result.json]
//   node scripts/try-analyze.mjs --image path/to/screenshot.png [--text "補充說明"]
// 本機開發用 Cloudflare 測試 token；正式站需要真的 Turnstile token，無法用此腳本。
import { readFile, writeFile } from "node:fs/promises";
import { extname } from "node:path";

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const base = opt("base") ?? "http://localhost:3000";
const body = { text: opt("text") ?? "", turnstileToken: "XXXX.DUMMY.TOKEN.XXXX" };
const imagePath = opt("image");
if (imagePath) {
  const mime = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp" }[
    extname(imagePath).toLowerCase()
  ];
  body.image = `data:${mime};base64,${(await readFile(imagePath)).toString("base64")}`;
}

const started = Date.now();
const res = await fetch(`${base}/api/analyze`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});
const events = (await res.text()).trim().split("\n").map((l) => JSON.parse(l));
const result = { ms: Date.now() - started, steps: events.filter((e) => e.type === "progress").map((e) => e.step), final: events.at(-1) };
const out = opt("out");
if (out) await writeFile(out, JSON.stringify(result, null, 2), "utf8");
else process.stdout.write(JSON.stringify(result, null, 2) + "\n");
