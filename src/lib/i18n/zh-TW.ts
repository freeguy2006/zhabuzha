// 介面文字集中管理：元件不寫死中文，之後要加語言只需新增同結構的檔案。
export const zhTW = {
  app: {
    name: "詐不詐",
    tagline: "丟進一則可疑訊息，幾秒內告訴你風險多高、可疑在哪、該怎麼做。",
    description:
      "可疑訊息判讀工具：貼上文字、截圖或網址，查證 165 涉詐網址與常見詐騙手法，給出風險等級與建議。",
  },
  disclaimer: {
    notOfficial: "本服務非 165 或任何政府機關的官方產品，判讀結果僅供參考。",
    call165: "有疑慮請撥 165 反詐騙諮詢專線。",
  },
  home: {
    comingSoon: "開發中，敬請期待。",
  },
} as const;

export type Messages = typeof zhTW;
export const t = zhTW;
