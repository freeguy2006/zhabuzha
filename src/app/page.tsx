import { Checker } from "@/components/Checker";
import { t } from "@/lib/i18n/zh-TW";

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 space-y-10 px-4 py-8">
      <div className="space-y-2">
        <h1 className="text-3xl font-bold tracking-wide text-brand sm:text-4xl elder:text-2xl sm:elder:text-[1.8rem]">{t.home.title}</h1>
        <p className="text-lg leading-relaxed text-muted">{t.app.tagline}</p>
      </div>

      <Checker />

      <div className="grid gap-4 sm:grid-cols-2">
        <section className="space-y-2 rounded-2xl bg-white/70 p-5">
          <h2 className="font-bold text-brand">{t.home.canCheckTitle}</h2>
          <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed">
            {t.home.canCheck.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </section>
        <section className="space-y-2 rounded-2xl bg-white/70 p-5">
          <h2 className="font-bold text-brand">{t.home.howTitle}</h2>
          <ol className="list-decimal space-y-1 pl-5 text-sm leading-relaxed">
            {t.home.how.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ol>
        </section>
      </div>
    </main>
  );
}
