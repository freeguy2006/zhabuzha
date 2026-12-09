import type { MetadataRoute } from "next";
import { t } from "@/lib/i18n/zh-TW";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${t.app.name}｜可疑訊息判讀`,
    short_name: t.app.name,
    description: t.app.description,
    lang: "zh-Hant-TW",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f7f9fb",
    theme_color: "#0f3d57",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    // Android：安裝後可從其他 App 的「分享」選單把訊息或截圖直接丟進來（由 public/sw.js 接手）
    share_target: {
      action: "/share-target",
      method: "POST",
      enctype: "multipart/form-data",
      params: {
        title: "title",
        text: "text",
        url: "url",
        files: [{ name: "image", accept: ["image/*"] }],
      },
    },
  };
}
