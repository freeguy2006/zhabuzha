import { t } from "@/lib/i18n/zh-TW";

// 首頁占位：T13 會換成單一輸入格與判讀流程
export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center gap-6 px-6 py-16">
      <h1 className="text-4xl font-bold text-brand">{t.app.name}</h1>
      <p className="text-lg leading-relaxed">{t.app.tagline}</p>
      <p className="rounded-lg bg-brand-soft px-4 py-3 text-muted">
        {t.home.comingSoon}
      </p>
      <footer className="mt-8 text-sm leading-relaxed text-muted">
        <p>{t.disclaimer.notOfficial}</p>
        <p>{t.disclaimer.call165}</p>
      </footer>
    </main>
  );
}
