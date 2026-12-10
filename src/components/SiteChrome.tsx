import Link from "next/link";
import { t } from "@/lib/i18n/zh-TW";
import { AccountLink } from "./AccountLink";
import { ElderToggle } from "./ElderMode";

export function SiteHeader() {
  return (
    <header className="border-b border-brand/10 bg-white/80 backdrop-blur">
      <div className="mx-auto flex w-full max-w-2xl items-center justify-between gap-3 px-4 py-3">
        <Link href="/" className="flex shrink-0 items-center gap-2 text-brand" aria-label={t.nav.home}>
          {/* 長輩模式的 1rem = 20px，所以換算回一般模式的 28px 圖示、20px 字 */}
          <ShieldMark className="h-7 w-7 elder:h-[1.4rem] elder:w-[1.4rem]" />
          <span className="whitespace-nowrap text-xl font-bold tracking-wide elder:text-base">{t.app.name}</span>
        </Link>
        <div className="flex items-center gap-1">
          <AccountLink />
          <ElderToggle />
        </div>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="mt-auto border-t border-brand/10 bg-white/60">
      <div className="mx-auto w-full max-w-2xl space-y-3 px-4 py-6 text-sm leading-relaxed text-muted">
        <p>
          {t.disclaimer.notOfficial}
          <br />
          {t.disclaimer.call165}
        </p>
        <nav className="flex flex-wrap gap-x-4 gap-y-1">
          <Link className="underline underline-offset-4 hover:text-brand" href="/about">{t.nav.about}</Link>
          <Link className="underline underline-offset-4 hover:text-brand" href="/privacy">{t.nav.privacy}</Link>
          <Link className="underline underline-offset-4 hover:text-brand" href="/terms">{t.nav.terms}</Link>
          <a className="underline underline-offset-4 hover:text-brand" href="https://github.com/freeguy2006/zhabuzha">GitHub</a>
        </nav>
      </div>
    </footer>
  );
}

export function ShieldMark({ className = "h-7 w-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <path d="M16 2.5 4.5 7v8.2c0 7.1 4.9 12.6 11.5 14.3 6.6-1.7 11.5-7.2 11.5-14.3V7L16 2.5Z" fill="currentColor" />
      <path d="M10.5 16.2 14.4 20l7.1-8" fill="none" stroke="#fff" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
