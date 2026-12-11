"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { compressImage, dataUrlBytes } from "@/lib/image";
import { t } from "@/lib/i18n/zh-TW";
import { takeSharedPayload } from "@/lib/share-target";
import type { AnalyzeEvent, AnalyzeStep, Report } from "@/lib/types";
import { FollowUp } from "./FollowUp";
import { ReportView } from "./ReportView";
import { Turnstile, type TurnstileHandle } from "./Turnstile";

const TEXT_MAX = 4000;
const IMAGE_MAX = 3_000_000;
const COUNT_FROM = TEXT_MAX - 500; // 快超過字數時才顯示字數
const ACCEPT = ["image/png", "image/jpeg", "image/webp", "image/heic", "image/heif"];

type Phase =
  | { kind: "idle" }
  | { kind: "running"; done: AnalyzeStep[]; current: AnalyzeStep }
  | { kind: "done"; report: Report }
  | { kind: "error"; message: string };

export function Checker() {
  const [text, setText] = useState("");
  const [image, setImage] = useState<string | null>(null);
  const [inputError, setInputError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [sharedNote, setSharedNote] = useState(false);
  const [pasteHint, setPasteHint] = useState<string | null>(null);
  const textArea = useRef<HTMLTextAreaElement>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const turnstile = useRef<TurnstileHandle>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  const addImage = useCallback(async (file: Blob) => {
    setInputError(null);
    if (file.type && !file.type.startsWith("image/")) return setInputError(t.input.notImage);
    try {
      const dataUrl = await compressImage(file);
      if (dataUrlBytes(dataUrl) > IMAGE_MAX) return setInputError(t.input.tooLarge);
      setImage(dataUrl);
    } catch {
      setInputError(t.input.imageError);
    }
  }, []);

  // 「貼上訊息」大按鈕：讀剪貼簿裡的截圖或文字；瀏覽器不允許時，提示長按輸入框貼上
  async function pasteFromClipboard() {
    setInputError(null);
    setPasteHint(null);
    const blocked = () => {
      setPasteHint(t.input.pasteBlocked);
      textArea.current?.focus();
    };
    const clip = navigator.clipboard;
    try {
      if (clip?.read) {
        for (const item of await clip.read()) {
          const imageType = item.types.find((ty) => ty.startsWith("image/"));
          if (imageType) return addImage(await item.getType(imageType));
          if (item.types.includes("text/plain")) {
            const s = await (await item.getType("text/plain")).text();
            if (s.trim()) return setText(s.slice(0, TEXT_MAX));
          }
        }
        return setPasteHint(t.input.pasteEmpty);
      }
      if (clip?.readText) {
        const s = await clip.readText();
        return s.trim() ? setText(s.slice(0, TEXT_MAX)) : setPasteHint(t.input.pasteEmpty);
      }
      blocked();
    } catch {
      blocked();
    }
  }

  // 從手機分享選單進來（?shared=1）：帶入暫存在本機的內容，不自動送出
  useEffect(() => {
    if (!new URLSearchParams(location.search).has("shared")) return;
    history.replaceState(null, "", "/");
    takeSharedPayload().then(async (p) => {
      if (!p) return;
      if (p.text) setText(p.text.slice(0, TEXT_MAX));
      if (p.image) await addImage(p.image);
      setSharedNote(true);
    });
  }, [addImage]);

  const steps: AnalyzeStep[] = ["verify", ...(image ? (["ocr"] as const) : []), "urls", "extract", "cases", "judge"];

  async function submit() {
    if (!text.trim() && !image) return setInputError(t.input.empty);
    if (text.length > TEXT_MAX) return setInputError(t.input.tooLong);
    setInputError(null);
    setPhase({ kind: "running", done: [], current: "verify" });

    let token: string;
    try {
      token = await turnstile.current!.getToken();
    } catch {
      return setPhase({ kind: "error", message: t.errors.verifyTimeout });
    }

    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, image: image ?? undefined, turnstileToken: token }),
      });
      if (!res.body) throw new TypeError("no body");
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      let finished = false;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          const ev = JSON.parse(line) as AnalyzeEvent;
          if (ev.type === "progress") {
            setPhase((p) =>
              p.kind === "running"
                ? { kind: "running", done: p.current === ev.step ? p.done : [...p.done, p.current], current: ev.step }
                : p,
            );
          } else if (ev.type === "result") {
            finished = true;
            setPhase({ kind: "done", report: ev.report });
          } else {
            finished = true;
            setPhase({ kind: "error", message: ev.message });
          }
        }
      }
      if (!finished) throw new TypeError("stream ended");
    } catch {
      setPhase({ kind: "error", message: t.errors.network });
    }
  }

  useEffect(() => {
    if (phase.kind === "done" || phase.kind === "error") {
      resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      resultRef.current?.focus({ preventScroll: true });
    }
  }, [phase.kind]);

  function reset() {
    setText("");
    setImage(null);
    setSharedNote(false);
    setPasteHint(null);
    setPhase({ kind: "idle" });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  const running = phase.kind === "running";

  return (
    <div className="space-y-6">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label htmlFor="message" className="sr-only">
          {t.input.label}
        </label>
        <div className="grid grid-cols-2 gap-3 elder:grid-cols-1">
          <button
            type="button"
            disabled={running}
            onClick={pasteFromClipboard}
            className="flex items-center justify-center gap-2 rounded-2xl border-2 border-brand bg-white px-3 py-4 text-lg font-bold text-brand shadow-sm transition hover:bg-brand-soft focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-50"
          >
            <svg viewBox="0 0 24 24" className="h-6 w-6 shrink-0" aria-hidden fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="6" y="4" width="12" height="17" rx="2" />
              <path d="M9 4.5V3h6v1.5M9 10h6M9 14h6" />
            </svg>
            {t.input.paste}
          </button>
          <button
            type="button"
            disabled={running}
            onClick={() => fileInput.current?.click()}
            className="flex items-center justify-center gap-2 rounded-2xl border-2 border-brand bg-white px-3 py-4 text-lg font-bold text-brand shadow-sm transition hover:bg-brand-soft focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-50"
          >
            <svg viewBox="0 0 24 24" className="h-6 w-6 shrink-0" aria-hidden fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="3" y="4" width="18" height="16" rx="3" />
              <circle cx="9" cy="10" r="2" />
              <path d="m21 16-5-5-9 9" />
            </svg>
            {t.input.attach}
          </button>
        </div>
        {pasteHint && (
          <p role="status" className="rounded-xl bg-brand-soft p-3 text-brand">
            {pasteHint}
          </p>
        )}
        <div
          className={`relative rounded-2xl border-2 bg-white shadow-sm transition ${
            dragging ? "border-brand bg-brand-soft" : "border-brand/20 focus-within:border-brand"
          }`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const file = Array.from(e.dataTransfer.files).find((f) => f.type.startsWith("image/"));
            if (file) addImage(file);
            else if (e.dataTransfer.files.length) setInputError(t.input.notImage);
            else {
              const dropped = e.dataTransfer.getData("text/plain");
              if (dropped) setText((v) => (v ? `${v}\n${dropped}` : dropped).slice(0, TEXT_MAX));
            }
          }}
        >
          <textarea
            ref={textArea}
            id="message"
            value={text}
            disabled={running}
            onChange={(e) => {
              setText(e.target.value);
              setPasteHint(null);
            }}
            onPaste={(e) => {
              const file = Array.from(e.clipboardData.files).find((f) => f.type.startsWith("image/"));
              if (file) {
                e.preventDefault();
                addImage(file);
              }
            }}
            rows={5}
            maxLength={TEXT_MAX}
            placeholder={t.input.placeholder}
            className="block w-full resize-y rounded-2xl bg-transparent px-4 py-4 text-base leading-relaxed outline-none placeholder:text-muted/80 disabled:opacity-60"
          />
          {dragging && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-2xl text-lg font-bold text-brand">
              {t.input.dropHere}
            </div>
          )}
          {image && (
            <div className="mx-4 mb-2 flex items-center gap-3 rounded-xl bg-brand-soft p-2">
              {/* eslint-disable-next-line @next/next/no-img-element -- 本機 data URL 預覽，不需要最佳化 */}
              <img src={image} alt={t.input.imageAttached} className="h-16 w-16 rounded-lg object-cover" />
              <div className="flex-1">
                <p className="text-sm font-medium text-brand">{t.input.imageAttached}</p>
                <p className="text-xs text-muted">{t.input.imageNotice}</p>
              </div>
              <button
                type="button"
                disabled={running}
                onClick={() => setImage(null)}
                className="rounded-lg px-3 py-2 text-sm font-semibold text-[#b42318] hover:bg-white disabled:opacity-50"
              >
                {t.input.removeImage}
              </button>
            </div>
          )}
          <input
            ref={fileInput}
            type="file"
            accept={ACCEPT.join(",")}
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) addImage(f);
              e.target.value = "";
            }}
          />
        </div>

        {text.length >= COUNT_FROM && (
          <p className="text-right text-sm text-muted tabular-nums">{t.input.charCount(text.length, TEXT_MAX)}</p>
        )}
        {sharedNote && <p className="rounded-xl bg-brand-soft p-3 text-sm text-brand">{t.input.shared}</p>}
        {inputError && (
          <p role="alert" className="text-sm font-medium text-[#b42318]">
            {inputError}
          </p>
        )}

        <button
          type="submit"
          disabled={running}
          className="w-full rounded-2xl bg-brand py-4 text-lg font-bold text-white shadow-md transition hover:bg-[#0b2f43] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-wait disabled:opacity-70"
        >
          {running ? t.input.submitting : t.input.submit}
        </button>
        <p className="text-center text-sm text-muted">🔒 {t.input.privacyHint}</p>
        <Turnstile ref={turnstile} />
      </form>

      {phase.kind === "running" && (
        <div className="space-y-3 rounded-2xl border border-brand/15 bg-white p-5" aria-live="polite">
          <p className="font-bold text-brand">
            {t.progress.title}
            <span className="ml-2 text-sm font-normal text-muted">{t.progress.note}</span>
          </p>
          <ol className="space-y-2">
            {steps.map((s) => {
              const isDone = phase.done.includes(s);
              const isCurrent = phase.current === s;
              return (
                <li key={s} className={`flex items-center gap-3 ${isDone || isCurrent ? "text-foreground" : "text-muted/70"}`}>
                  <span
                    aria-hidden
                    className={`flex h-6 w-6 items-center justify-center rounded-full text-xs ${
                      isDone ? "bg-[#067647] text-white" : isCurrent ? "border-2 border-brand border-t-transparent motion-safe:animate-spin" : "border-2 border-brand/20"
                    }`}
                  >
                    {isDone ? "✓" : ""}
                  </span>
                  <span className={isCurrent ? "font-semibold" : ""}>{t.steps[s]}</span>
                </li>
              );
            })}
          </ol>
        </div>
      )}

      <div ref={resultRef} tabIndex={-1} className="scroll-mt-4 outline-none">
        {phase.kind === "error" && (
          <div role="alert" className="space-y-3 rounded-2xl border border-[#f3b8b1] bg-[#fff4f2] p-5">
            <p className="font-semibold text-[#7a1d13]">{phase.message}</p>
            <button type="button" onClick={submit} className="rounded-xl bg-brand px-5 py-2.5 font-semibold text-white">
              {t.errors.retry}
            </button>
          </div>
        )}
        {phase.kind === "done" && (
          <div className="space-y-6">
            <ReportView report={phase.report} />
            <FollowUp report={phase.report} />
            <button
              type="button"
              onClick={reset}
              className="w-full rounded-2xl border-2 border-brand py-3 text-lg font-bold text-brand transition hover:bg-brand-soft"
            >
              {t.report.again}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
