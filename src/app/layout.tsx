import type { Metadata, Viewport } from "next";
import { ServiceWorker } from "@/components/ServiceWorker";
import { SiteFooter, SiteHeader } from "@/components/SiteChrome";
import { t } from "@/lib/i18n/zh-TW";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(t.app.url),
  title: { default: `${t.app.name}｜可疑訊息判讀`, template: `%s｜${t.app.name}` },
  description: t.app.description,
  applicationName: t.app.name,
  appleWebApp: { capable: true, title: t.app.name, statusBarStyle: "default" },
  openGraph: { title: t.app.name, description: t.app.description, locale: "zh_TW", type: "website" },
};

export const viewport: Viewport = {
  themeColor: "#0f3d57",
};

// 長輩模式要在第一次繪製前套用，避免畫面先小字再跳大字
const elderBootstrap = `try{if(localStorage.getItem("zbz-elder")==="1")document.documentElement.classList.add("elder")}catch(e){}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="zh-Hant-TW" className="h-full antialiased" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: elderBootstrap }} />
      </head>
      <body className="flex min-h-full flex-col">
        <SiteHeader />
        {children}
        <SiteFooter />
        <ServiceWorker />
      </body>
    </html>
  );
}
