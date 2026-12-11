import { Checker } from "@/components/Checker";
import { t } from "@/lib/i18n/zh-TW";

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 space-y-8 px-4 py-8">
      <div className="space-y-2">
        <h1 className="text-3xl font-bold tracking-wide text-brand sm:text-4xl elder:text-2xl sm:elder:text-[1.8rem]">{t.home.title}</h1>
        <p className="whitespace-pre-line text-lg leading-relaxed text-muted">{t.home.subtitle}</p>
      </div>

      <Checker />

      {/* 說明完全收成一欄，點了才展開（讓長輩也用得順手：首頁字不要太多） */}
      <details className="group rounded-2xl bg-white/70 p-5">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-bold text-brand [&::-webkit-details-marker]:hidden">
          {t.home.moreInfo}
          <svg viewBox="0 0 24 24" aria-hidden className="h-6 w-6 shrink-0 transition group-open:rotate-180" fill="none" stroke="currentColor" strokeWidth="2.5">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </summary>
        <div className="mt-4 space-y-4">
          <section className="space-y-2">
            <h2 className="font-bold text-brand">{t.home.canCheckTitle}</h2>
            <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed">
              {t.home.canCheck.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </section>
          <section className="space-y-2">
            <h2 className="font-bold text-brand">{t.home.howTitle}</h2>
            <ol className="list-decimal space-y-1 pl-5 text-sm leading-relaxed">
              {t.home.how.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ol>
          </section>
        </div>
      </details>
    </main>
  );
}
