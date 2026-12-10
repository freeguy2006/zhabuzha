import type { Metadata } from "next";
import Link from "next/link";
import { GoogleLogin } from "@/components/GoogleLogin";
import { t } from "@/lib/i18n/zh-TW";

export const metadata: Metadata = { title: t.account.loginTitle };

export default function Page() {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 space-y-6 px-4 py-8 leading-relaxed">
      <Link href="/" className="text-sm font-semibold text-brand underline underline-offset-4">
        ← {t.nav.home}
      </Link>
      <h1 className="text-3xl font-bold text-brand elder:text-2xl">{t.account.loginTitle}</h1>
      <div className="space-y-2">
        <p>{t.account.loginIntro}</p>
        <ul className="list-disc space-y-1 pl-6">
          {t.account.loginBenefits.map((b) => (
            <li key={b}>{b}</li>
          ))}
        </ul>
      </div>
      <GoogleLogin />
      <p className="text-sm text-muted">
        {t.account.loginPrivacy}{" "}
        <Link href="/privacy" className="underline underline-offset-4">{t.account.privacyLink}</Link>
      </p>
    </main>
  );
}
