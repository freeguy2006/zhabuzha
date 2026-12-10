import type { Metadata } from "next";
import Link from "next/link";
import { History } from "@/components/History";
import { t } from "@/lib/i18n/zh-TW";

export const metadata: Metadata = { title: t.account.historyTitle };

export default function Page() {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 space-y-6 px-4 py-8 leading-relaxed">
      <Link href="/" className="text-sm font-semibold text-brand underline underline-offset-4">
        ← {t.nav.home}
      </Link>
      <div className="space-y-2">
        <h1 className="text-3xl font-bold text-brand elder:text-2xl">{t.account.historyTitle}</h1>
        <p className="text-sm text-muted">{t.account.historyIntro}</p>
      </div>
      <History />
    </main>
  );
}
