// 詐不詐 service worker：只處理 Web Share Target，不快取任何頁面。
// 手機把訊息或截圖「分享」給已安裝的詐不詐時，瀏覽器會 POST 到 /share-target；
// 這裡把內容暫存在本機 Cache Storage，再導回首頁由頁面讀出並立即刪除。內容不送到伺服器。
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "POST" || url.pathname !== "/share-target") return;

  event.respondWith(
    (async () => {
      try {
        const form = await event.request.formData();
        const text = ["title", "text", "url"]
          .map((k) => form.get(k))
          .filter((v) => typeof v === "string" && v.trim())
          .join("\n");
        const file = form.getAll("image").find((f) => f instanceof File && f.type.startsWith("image/"));
        await caches.delete("zbz-share");
        const cache = await caches.open("zbz-share");
        await cache.put(
          "/__share/meta",
          new Response(JSON.stringify({ text, at: Date.now() }), { headers: { "Content-Type": "application/json" } }),
        );
        if (file) await cache.put("/__share/image", new Response(file, { headers: { "Content-Type": file.type } }));
      } catch (e) {
        // 讀不到就直接回首頁
      }
      return Response.redirect("/?shared=1", 303);
    })(),
  );
});
