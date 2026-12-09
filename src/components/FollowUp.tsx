"use client";

import { useState } from "react";
import { t } from "@/lib/i18n/zh-TW";
import type { ChatMessage, Report } from "@/lib/types";

const MAX_QUESTIONS = 5;

// 追問：對話只存在這個分頁的記憶體，每次連同報告摘要一起送到伺服器，伺服器不保存。
export function FollowUp({ report }: { report: Report }) {
  const [history, setHistory] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const asked = history.filter((m) => m.role === "user").length;
  const remaining = MAX_QUESTIONS - asked;

  async function ask(question: string) {
    const q = question.trim().slice(0, 300);
    if (!q || loading || remaining <= 0) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          context: {
            message: report.message.slice(0, 8000),
            verdict: report.verdict.slice(0, 200),
            level: report.level,
            scamType: report.scamType.slice(0, 40),
            reasons: report.reasons.slice(0, 4).map((r) => r.text.slice(0, 300)),
          },
          history,
          question: q,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { answer?: string; error?: string };
      if (!res.ok || !data.answer) throw new Error(data.error || t.chat.error);
      // 模型偶爾仍會輸出 Markdown 記號，顯示前拿掉
      const answer = data.answer.replace(/\*\*/g, "").replace(/^\s*(#+|>)\s*/gm, "");
      setHistory((h) => [...h, { role: "user", content: q }, { role: "assistant", content: answer }]);
      setInput("");
    } catch (e) {
      setError(e instanceof TypeError ? t.errors.network : e instanceof Error ? e.message : t.chat.error);
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="space-y-4 rounded-2xl border border-brand/15 bg-white p-5 shadow-sm">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-lg font-bold text-brand">{t.chat.title}</h3>
        <p className="text-sm text-muted">{remaining > 0 ? t.chat.remaining(remaining) : t.chat.limit}</p>
      </div>

      {history.length > 0 && (
        <ol className="space-y-3" aria-live="polite">
          {history.map((m, i) => (
            <li
              key={i}
              className={
                m.role === "user"
                  ? "ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-brand px-4 py-2 text-white"
                  : "w-fit max-w-[92%] whitespace-pre-wrap rounded-2xl rounded-bl-sm bg-brand-soft px-4 py-3 leading-relaxed"
              }
            >
              {m.content}
            </li>
          ))}
        </ol>
      )}

      {history.length === 0 && (
        <div className="flex flex-wrap gap-2">
          {t.chat.suggestions.map((s) => (
            <button
              key={s}
              type="button"
              disabled={loading}
              onClick={() => ask(s)}
              className="rounded-full border border-brand/25 px-3 py-1.5 text-sm text-brand transition hover:bg-brand-soft disabled:opacity-50"
            >
              {s}
            </button>
          ))}
        </div>
      )}

      {remaining > 0 && (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            ask(input);
          }}
        >
          <label className="sr-only" htmlFor="followup">{t.chat.title}</label>
          <input
            id="followup"
            value={input}
            maxLength={300}
            onChange={(e) => setInput(e.target.value)}
            placeholder={t.chat.placeholder}
            className="min-w-0 flex-1 rounded-xl border border-brand/25 bg-white px-4 py-3 outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="shrink-0 rounded-xl bg-brand px-5 font-semibold text-white transition hover:bg-[#0b2f43] disabled:opacity-50"
          >
            {loading ? "…" : t.chat.send}
          </button>
        </form>
      )}
      {error && <p role="alert" className="text-sm text-[#b42318]">{error}</p>}
    </section>
  );
}
