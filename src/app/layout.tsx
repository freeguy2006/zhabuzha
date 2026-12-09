import type { Metadata, Viewport } from "next";
import { t } from "@/lib/i18n/zh-TW";
import "./globals.css";

export const metadata: Metadata = {
  title: `${t.app.name}｜可疑訊息判讀`,
  description: t.app.description,
};

export const viewport: Viewport = {
  themeColor: "#0f3d57",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="zh-Hant-TW" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
