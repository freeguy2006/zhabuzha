import Link from "next/link";
import { t } from "@/lib/i18n/zh-TW";
import type { LegalDoc } from "@/lib/i18n/legal.zh-TW";

export function LegalPage({ doc }: { doc: LegalDoc }) {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 space-y-8 px-4 py-8 leading-relaxed">
      <div className="space-y-2">
        <Link href="/" className="text-sm font-semibold text-brand underline underline-offset-4">
          ← {t.nav.home}
        </Link>
        <h1 className="text-3xl font-bold text-brand elder:text-2xl">{doc.title}</h1>
        <p className="text-sm text-muted">{doc.updated}</p>
        <p className="text-lg">{doc.intro}</p>
      </div>
      {doc.sections.map((s) => (
        <section key={s.heading} className="space-y-3">
          <h2 className="text-xl font-bold text-brand">{s.heading}</h2>
          {s.body.map((b, i) =>
            Array.isArray(b) ? (
              <ul key={i} className="list-disc space-y-2 pl-6">
                {b.map((li) => (
                  <li key={li}>{li}</li>
                ))}
              </ul>
            ) : (
              <p key={i}>{b}</p>
            ),
          )}
        </section>
      ))}
    </main>
  );
}
