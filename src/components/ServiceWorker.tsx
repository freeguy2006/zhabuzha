"use client";

import { useEffect } from "react";

// 註冊 service worker：只用來接手機「分享到詐不詐」，不做離線快取
export function ServiceWorker() {
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {});
    }
  }, []);
  return null;
}
