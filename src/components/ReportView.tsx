"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { t } from "@/lib/i18n/zh-TW";
import { phoneLookupUrl } from "@/lib/phone/lookup";
import type { Report, RiskLevel } from "@/lib/types";
import { HighlightedMessage } from "./HighlightedMessage";
import { RiskGauge } from "./RiskGauge";
import { useSpeech } from "./useSpeech";

export const LEVEL_STYLE: Record<RiskLevel, { badge: string; panel: string; icon: string }> = {
  high: { badge: "bg-[#b42318] text-white", panel: "border-[#f3b8b1] bg-[#fff4f2]", icon: "⚠️" },
  caution: { badge: "bg-[#93520a] text-white", panel: "border-[#f0d39a] bg-[#fffaeb]", icon: "🔍" },
  low: { badge: "bg-[#067647] text-white", panel: "border-[#a9dcc0] bg-[#effaf4]", icon: "🛡️" },
  unknown: { badge: "bg-[#475467] text-white", panel: "border-[#d0d5dd] bg-[#f5f7f9]", icon: "❔" },
};

function shareUrl(report: Report) {
  const text = t.report.shareText(report.verdict, t.levels[report.level].label, report.score, report.advice[0] ?? "");
  return `https://line.me/R/share?text=${encodeURIComponent(text)}`;
}

// 簡單版的「現在請這樣做」：AI 沒給長輩版三件事時，改用一般建議的前三項，避免空白
function simpleActions(report: Report) {
  return report.elderActions.length > 0 ? report.elderActions : report.advice.slice(0, 3);
}

function speechText(report: Report, simple: boolean) {
  const level = t.levels[report.level].label;
  if (simple) return `${level}。${report.elderSummary || report.verdict}。${simpleActions(report).join("。")}。`;
  return `${level}，${report.score}${t.report.scoreUnit}。${report.verdict}。${t.report.advice}：${report.advice.join("。")}。`;
}

function ActionButtons({ report, simple }: { report: Report; simple: boolean }) {
  const { supported, speaking, speak, stop } = useSpeech();
  const big = simple ? "py-4 text-lg" : "py-3";
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <a
        href="tel:165"
        className={`flex items-center justify-center gap-2 rounded-xl bg-brand px-4 font-semibold text-white shadow-sm transition hover:bg-[#0b2f43] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-brand ${big}`}
      >
        <span aria-hidden>📞</span>
        {t.report.call165}
      </a>
      <a
        href={shareUrl(report)}
        target="_blank"
        rel="noopener noreferrer"
        className={`flex items-center justify-center gap-2 rounded-xl bg-[#06c755] px-4 font-semibold text-white shadow-sm transition hover:bg-[#05a548] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#06c755] ${big}`}
      >
        <span aria-hidden>💬</span>
        {t.report.share}
      </a>
      {supported && (
        <button
          type="button"
          onClick={() => (speaking ? stop() : speak(speechText(report, simple)))}
          aria-pressed={speaking}
          className={`flex items-center justify-center gap-2 rounded-xl border-2 border-brand bg-white px-4 font-semibold text-brand transition hover:bg-brand-soft focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-brand ${big}`}
        >
          <span aria-hidden>{speaking ? "⏹️" : "🔊"}</span>
          {speaking ? t.report.stopSpeak : t.report.speak}
        </button>
      )}
    </div>
  );
}

function SavedNote({ report }: { report: Report }) {
  if (!report.saved) return null;
  return (
    <p className="text-sm text-muted">
      {t.account.savedNote}{" "}
      <Link href="/history" className="font-semibold text-brand underline underline-offset-4">{t.nav.history}</Link>
    </p>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h3 className="text-lg font-bold text-brand">{title}</h3>
      {children}
    </section>
  );
}

// 簡單版：所有人預設看到（不是只給長輩用，但要讓長輩也用得順手）。長輩模式只負責放大字與高對比，這裡用 elder: 讓長輩模式的字級和原本一樣
function SimpleReport({ report, onFull }: { report: Report; onFull: () => void }) {
  const style = LEVEL_STYLE[report.level];
  const levelText = t.levels[report.level];
  const actions = simpleActions(report);
  return (
    <div className="space-y-6">
      <div className={`space-y-3 rounded-2xl border-2 p-6 text-center ${style.panel}`}>
        <p className={`inline-block rounded-full px-6 py-2 text-2xl font-bold elder:text-3xl ${style.badge}`}>
          <span aria-hidden className="mr-2">{style.icon}</span>
          {levelText.label}
        </p>
        <p className="text-muted">{levelText.hint}</p>
        <p className="text-xl font-bold leading-snug elder:text-2xl">{report.elderSummary || report.verdict}</p>
      </div>
      {actions.length > 0 && (
        <section className="space-y-3">
          <h3 className="text-xl font-bold text-brand elder:text-2xl">{t.report.elderActions}</h3>
          <ol className="space-y-3">
            {actions.map((a, i) => (
              <li key={i} className="flex items-center gap-4 rounded-xl border-2 border-brand/20 bg-white p-4 text-lg font-semibold elder:text-xl">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand text-lg text-white">{i + 1}</span>
                {a}
              </li>
            ))}
          </ol>
        </section>
      )}
      <ActionButtons report={report} simple />
      <SavedNote report={report} />
      <p className="rounded-xl bg-brand-soft p-4 text-sm leading-relaxed text-brand">{t.report.feedbackNote}</p>
      <button
        type="button"
        onClick={onFull}
        aria-expanded={false}
        className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-brand/30 bg-white py-3 text-lg font-semibold text-brand transition hover:bg-brand-soft"
      >
        {t.report.fullReport}
        <svg viewBox="0 0 24 24" aria-hidden className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.5">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
    </div>
  );
}

function FullReport({ report }: { report: Report }) {
  const style = LEVEL_STYLE[report.level];
  const [showMessage, setShowMessage] = useState(true);
  const levelText = t.levels[report.level];
  const calm = report.level === "low";
  return (
    <div className="space-y-8">
      <div className={`grid items-center gap-4 rounded-2xl border p-5 sm:grid-cols-[220px_1fr] ${style.panel}`}>
        <div className="flex flex-col items-center">
          <RiskGauge score={report.score} level={report.level} label={`${t.report.score} ${report.score}`} />
          {report.level !== "unknown" && (
            <p className="-mt-2 text-sm text-muted">
              {t.report.score} <span className="text-2xl font-bold text-foreground">{report.score}</span> {t.report.scoreUnit}
            </p>
          )}
        </div>
        <div className="space-y-2">
          <p className={`inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-xl font-bold ${style.badge}`}>
            <span aria-hidden>{style.icon}</span>
            {levelText.label}
          </p>
          <p className="text-sm text-muted">{levelText.hint}</p>
          <p className="text-xl font-bold leading-snug">{report.verdict}</p>
          <p className="text-sm">
            <span className="text-muted">{t.report.type}：</span>
            <span className="font-semibold">{report.scamType}</span>
          </p>
        </div>
      </div>

      <ActionButtons report={report} simple={false} />
      <SavedNote report={report} />

      {report.reasons.length > 0 && (
        <Section title={t.report.reasons}>
          <ul className="space-y-3">
            {report.reasons.map((r, i) => (
              <li key={i} className="rounded-xl border border-brand/10 bg-white p-4">
                <p className="font-medium">{r.text}</p>
                {r.quote && (
                  <blockquote
                    className={`mt-2 border-l-4 pl-3 text-sm ${calm ? "border-brand/40 text-brand" : "border-[#d0473b] text-[#7a1d13]"}`}
                  >
                    「{r.quote}」
                  </blockquote>
                )}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {report.advice.length > 0 && (
        <Section title={t.report.advice}>
          <ol className="list-decimal space-y-2 rounded-xl border border-brand/10 bg-white p-4 pl-9">
            {report.advice.map((a, i) => (
              <li key={i} className="pl-1 leading-relaxed">{a}</li>
            ))}
          </ol>
        </Section>
      )}

      {report.urlChecks.length > 0 && (
        <Section title={t.report.urls}>
          <ul className="space-y-3">
            {report.urlChecks.map((u) => (
              <li key={u.url} className="space-y-1 rounded-xl border border-brand/10 bg-white p-4">
                {/* 只顯示網域文字，不做成可點的連結，避免誤點 */}
                <p className="break-all font-mono text-sm">{u.host}</p>
                <p className={`text-sm font-semibold ${u.blacklisted ? "text-[#b42318]" : "text-[#067647]"}`}>
                  {u.blacklisted
                    ? `⛔ ${t.report.urlBlacklisted((u.blacklistSources ?? ["165"]).map((s) => t.report.blacklistSource[s]).join("與"))}`
                    : `✓ ${t.report.urlClean}`}
                </p>
                {u.blacklistNote && <p className="text-xs text-muted">{t.report.blacklistNote(u.blacklistNote)}</p>}
                {u.flags.length > 0 && (
                  <ul className="flex flex-wrap gap-2 pt-1">
                    {u.flags.map((f) => (
                      <li key={f} className="rounded-full bg-[#fff1e6] px-3 py-1 text-xs font-medium text-[#93520a]">
                        {t.report.flags[f]}
                      </li>
                    ))}
                  </ul>
                )}
                {u.domainAgeDays !== undefined && <p className="text-xs text-muted">{t.report.domainAge(u.domainAgeDays)}</p>}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {report.phoneChecks.length > 0 && (
        <Section title={t.report.phones}>
          <ul className="space-y-3">
            {report.phoneChecks.map((p) => {
              const lookup = phoneLookupUrl(p.digits);
              return (
                <li key={p.digits} className="space-y-1 rounded-xl border border-brand/10 bg-white p-4">
                  {/* 只顯示號碼文字，不做成可撥打的連結，避免誤撥 */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-mono text-sm">{p.display}</p>
                    {lookup && (
                      <a
                        href={lookup}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        referrerPolicy="no-referrer"
                        className="rounded-lg border border-brand/20 px-3 py-1.5 text-sm font-semibold text-brand hover:bg-brand-soft"
                      >
                        {t.report.phoneLookup} ↗
                      </a>
                    )}
                  </div>
                  <p className="text-sm text-muted">{t.report.phoneKind[p.kind]}</p>
                  {p.flags.length > 0 && (
                    <ul className="flex flex-wrap gap-2 pt-1">
                      {p.flags.map((f) => (
                        <li key={f} className="rounded-full bg-[#fff1e6] px-3 py-1 text-xs font-medium text-[#93520a]">
                          {t.report.phoneFlags[f]}
                        </li>
                      ))}
                    </ul>
                  )}
                  {p.reports && (
                    <div className="mt-2 space-y-2 rounded-lg bg-brand-soft/60 p-3 text-sm leading-relaxed">
                      <p>{t.report.phoneReports(p.reports.count)}</p>
                      {/* 每則查核附出處連結（CC BY-SA 4.0 要求）；由使用者自己點開 cofacts.tw，本站不代為連線 */}
                      <ul className="flex flex-wrap gap-2">
                        {p.reports.articleIds.map((id, i) => (
                          <li key={id}>
                            <a
                              href={`https://cofacts.tw/article/${encodeURIComponent(id)}`}
                              target="_blank"
                              rel="noopener noreferrer nofollow"
                              referrerPolicy="no-referrer"
                              className="inline-block rounded-lg border border-brand/20 bg-white px-3 py-1 font-semibold text-brand hover:bg-brand-soft"
                            >
                              {t.report.phoneReportLink(i + 1)} ↗
                            </a>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {report.phoneChecks.some((p) => p.reports) && (
            <p className="pt-2 text-xs leading-relaxed text-muted">
              {t.report.cofactsAttribution}{" "}
              <a className="underline underline-offset-2" href="https://line.me/ti/p/@cofacts" target="_blank" rel="noopener noreferrer">
                https://line.me/ti/p/@cofacts
              </a>
              <br />
              {t.report.cofactsNotEndorsed}
            </p>
          )}
          <p className="pt-2 text-xs text-muted">{t.report.phoneNote}</p>
        </Section>
      )}

      {report.message && (
        <Section title={calm ? t.report.messagePlain : t.report.message}>
          <button
            type="button"
            onClick={() => setShowMessage((v) => !v)}
            aria-expanded={showMessage}
            className="text-sm font-semibold text-brand underline underline-offset-4"
          >
            {showMessage ? t.report.hideMessage : t.report.showMessage}
          </button>
          {showMessage && (
            <HighlightedMessage message={report.message} quotes={report.quotes} tone={calm ? "neutral" : "alert"} />
          )}
        </Section>
      )}

      {report.similarCases.length > 0 && (
        <Section title={t.report.cases}>
          <ul className="space-y-2">
            {report.similarCases.map((c) => (
              <li key={c.title} className="flex items-start justify-between gap-3 rounded-xl border border-brand/10 bg-white p-3 text-sm">
                <span>
                  <span className="font-medium">{c.title}</span>
                  <span className="block text-xs text-muted">{c.source}</span>
                </span>
                <span className="shrink-0 text-xs text-muted">{t.report.similarity(Math.round(c.similarity * 100))}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {report.adjustments.length > 0 && (
        <Section title={t.report.adjustments}>
          <ul className="list-disc space-y-1 pl-6 text-sm text-muted">
            {report.adjustments.map((a, i) => (
              <li key={i}>{a}</li>
            ))}
          </ul>
        </Section>
      )}

      <p className="rounded-xl bg-brand-soft p-4 text-sm leading-relaxed text-brand">{t.report.feedbackNote}</p>
    </div>
  );
}

export function ReportView({ report }: { report: Report }) {
  const [full, setFull] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  // 切換簡單版／詳細版後回到報告開頭，免得停在頁面中間找不到
  const show = (v: boolean) => {
    setFull(v);
    requestAnimationFrame(() => top.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };
  return (
    <div ref={top} className="scroll-mt-4">
      {full ? (
        <div className="space-y-4">
          <button type="button" onClick={() => show(false)} className="text-lg font-semibold text-brand underline underline-offset-4">
            ← {t.report.simpleReport}
          </button>
          <FullReport report={report} />
        </div>
      ) : (
        <SimpleReport report={report} onFull={() => show(true)} />
      )}
    </div>
  );
}
