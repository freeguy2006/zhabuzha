// 讀取手機「分享到詐不詐」帶來的內容。service worker（public/sw.js）只把內容暫存在本機的
// Cache Storage，這裡讀出後立刻刪除；內容不經過伺服器、也不出現在網址列。
const CACHE = "zbz-share";
const MAX_AGE_MS = 10 * 60 * 1000;

export async function takeSharedPayload(): Promise<{ text: string; image?: Blob } | null> {
  if (!("caches" in window)) return null;
  try {
    const cache = await caches.open(CACHE);
    const meta = await cache.match("/__share/meta");
    if (!meta) return null;
    const { text, at } = (await meta.json()) as { text: string; at: number };
    const img = await cache.match("/__share/image");
    const image = img ? await img.blob() : undefined;
    await caches.delete(CACHE);
    if (Date.now() - at > MAX_AGE_MS) return null;
    return { text: text ?? "", image };
  } catch {
    return null;
  }
}
