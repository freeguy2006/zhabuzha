"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { t } from "@/lib/i18n/zh-TW";
import { authAvailable, browserClient } from "@/lib/supabase/browser";
import type { RiskLevel } from "@/lib/types";
import { LEVEL_STYLE } from "./ReportView";

interface Row {
  id: string;
  created_at: string;
  level: RiskLevel;
  score: number;
  scam_type: string;
  verdict: string;
  reasons: string[];
  advice: string[];
  quotes: string[];
}

type State = "loading" | "signedOut" | "ready" | "error" | "deleted";

const dateFmt = new Intl.DateTimeFormat("zh-TW", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Taipei" });

// 我的紀錄（T21）與刪除帳號（T22）。用瀏覽器端用戶端讀取，資料庫 RLS 保證只看得到、刪得到自己的紀錄。
export function History() {
  const router = useRouter();
  const [state, setState] = useState<State>(authAvailable ? "loading" : "signedOut");
  const [rows, setRows] = useState<Row[]>([]);
  const [email, setEmail] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!authAvailable) return;
    let alive = true;
    (async () => {
      const supabase = browserClient();
      const { data: auth } = await supabase.auth.getUser(); // 向伺服器確認登入狀態
      if (!alive) return;
      if (!auth.user) return setState("signedOut");
      setEmail(auth.user.email ?? null);
      const { data, error } = await supabase
        .from("reports")
        .select("id, created_at, level, score, scam_type, verdict, reasons, advice, quotes")
        .order("created_at", { ascending: false })
        .limit(100);
      if (!alive) return;
      if (error) return setState("error");
      setRows((data ?? []) as Row[]);
      setState("ready");
    })();
    return () => {
      alive = false;
    };
  }, []);

  async function removeOne(id: string) {
    setMessage(null);
    const { error } = await browserClient().from("reports").delete().eq("id", id);
    if (error) setMessage(t.account.deleteFailed);
    else setRows((r) => r.filter((x) => x.id !== id));
  }

  async function signOut() {
    await browserClient().auth.signOut();
    router.push("/");
  }

  if (state === "loading") return <p className="text-muted">{t.account.loading}</p>;
  if (state === "error") return <p role="alert">{t.account.loadError}</p>;
  if (state === "deleted") {
    return (
      <div className="space-y-4">
        <p role="status" className="rounded-xl bg-brand-soft px-4 py-3 text-lg">{t.account.deleted}</p>
        <Link href="/" className="font-semibold text-brand underline underline-offset-4">{t.nav.home}</Link>
      </div>
    );
  }
  if (state === "signedOut") {
    return (
      <div className="space-y-4">
        <p>{t.account.signedOut}</p>
        <Link href="/login" className="inline-block rounded-xl bg-brand px-5 py-3 font-semibold text-white">{t.nav.login}</Link>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {email && <p className="text-sm text-muted">{t.account.signedInAs(email)}</p>}
      {message && <p role="alert" className="text-[#b42318]">{message}</p>}

      {rows.length === 0 ? (
        <div className="space-y-3 rounded-2xl border border-brand/15 bg-white p-5">
          <p>{t.account.empty}</p>
          <Link href="/" className="font-semibold text-brand underline underline-offset-4">{t.account.goCheck}</Link>
        </div>
      ) : (
        <ul className="space-y-4">
          {rows.map((r) => (
            <li key={r.id} className={`space-y-3 rounded-2xl border p-4 ${LEVEL_STYLE[r.level].panel}`}>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className={`rounded-full px-3 py-1 font-semibold ${LEVEL_STYLE[r.level].badge}`}>
                  {LEVEL_STYLE[r.level].icon} {t.levels[r.level].label}
                </span>
                <span className="font-semibold">{r.score} {t.report.scoreUnit}</span>
                <span className="text-muted">{r.scam_type}</span>
                <time className="ml-auto text-muted" dateTime={r.created_at}>{dateFmt.format(new Date(r.created_at))}</time>
              </div>
              <p className="font-semibold">{r.verdict}</p>
              <details className="group">
                <summary className="cursor-pointer text-sm font-semibold text-brand">{t.account.details}</summary>
                <div className="mt-3 space-y-3 text-sm leading-relaxed">
                  <Block title={t.report.reasons} items={r.reasons} />
                  <Block title={t.report.advice} items={r.advice} />
                  <Block title={t.account.quotes} items={r.quotes} />
                </div>
              </details>
              <button
                type="button"
                onClick={() => removeOne(r.id)}
                className="text-sm text-muted underline underline-offset-4 hover:text-[#b42318]"
              >
                {t.account.deleteOne}
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={signOut}
          className="rounded-xl border-2 border-brand px-5 py-2.5 font-semibold text-brand hover:bg-brand-soft"
        >
          {t.account.signOut}
        </button>
      </div>

      <DeleteAccount onDeleted={() => setState("deleted")} />
    </div>
  );
}

function Block({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div className="space-y-1">
      <p className="font-semibold">{title}</p>
      <ul className="list-disc space-y-1 pl-5">
        {items.map((x, i) => (
          <li key={i}>{x}</li>
        ))}
      </ul>
    </div>
  );
}

// 刪除帳號：兩段式確認（不用瀏覽器的 confirm 對話框）
function DeleteAccount({ onDeleted }: { onDeleted: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/account", { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || t.server.internal);
      await browserClient().auth.signOut({ scope: "local" }).catch(() => undefined);
      onDeleted();
    } catch (e) {
      setError(e instanceof TypeError ? t.errors.network : e instanceof Error ? e.message : t.server.internal);
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3 rounded-2xl border border-[#f3b8b1] bg-white p-5">
      <h2 className="text-lg font-bold text-[#b42318]">{t.account.dangerTitle}</h2>
      <p className="text-sm leading-relaxed">{t.account.dangerBody}</p>
      {!confirming ? (
        <button
          type="button"
          onClick={() => setConfirming(true)}
          className="rounded-xl border-2 border-[#b42318] px-5 py-2.5 font-semibold text-[#b42318] hover:bg-[#fff4f2]"
        >
          {t.account.deleteAccount}
        </button>
      ) : (
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={remove}
            disabled={busy}
            className="rounded-xl bg-[#b42318] px-5 py-2.5 font-semibold text-white disabled:opacity-60"
          >
            {busy ? t.account.deletingAccount : t.account.confirmDelete}
          </button>
          <button
            type="button"
            onClick={() => setConfirming(false)}
            disabled={busy}
            className="rounded-xl border-2 border-brand/30 px-5 py-2.5 font-semibold text-brand"
          >
            {t.account.cancel}
          </button>
        </div>
      )}
      {error && <p role="alert" className="text-[#b42318]">{error}</p>}
    </section>
  );
}
