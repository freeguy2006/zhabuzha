"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";

// Cloudflare Turnstile：以 interaction-only 呈現，多數使用者看不到任何挑戰。
// 本機未設定站台金鑰時使用官方「永遠通過」測試金鑰。
const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || "1x00000000000000000000AA";

interface TurnstileApi {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string;
  reset: (id: string) => void;
  remove: (id: string) => void;
}
declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

export interface TurnstileHandle {
  getToken: () => Promise<string>;
}

let scriptPromise: Promise<void> | null = null;
function loadScript() {
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("turnstile script failed"));
    document.head.appendChild(s);
  });
  return scriptPromise;
}

type Waiter = { resolve: (t: string) => void; reject: (e: Error) => void };

export const Turnstile = forwardRef<TurnstileHandle>(function Turnstile(_props, ref) {
  const box = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);
  const token = useRef<string | null>(null);
  const failed = useRef(false);
  const waiters = useRef<Waiter[]>([]);

  useEffect(() => {
    let cancelled = false;
    const fail = () => {
      failed.current = true;
      waiters.current.splice(0).forEach((w) => w.reject(new Error("turnstile failed")));
    };
    loadScript()
      .then(() => {
        if (cancelled || !box.current || !window.turnstile) return;
        widgetId.current = window.turnstile.render(box.current, {
          sitekey: SITE_KEY,
          appearance: "interaction-only",
          language: "zh-tw",
          callback: (tk: string) => {
            failed.current = false;
            token.current = tk;
            waiters.current.splice(0).forEach((w) => w.resolve(tk));
          },
          "expired-callback": () => {
            token.current = null;
          },
          // 回傳 true 表示已處理，Turnstile 就不會丟出未攔截的錯誤
          "error-callback": () => {
            fail();
            return true;
          },
        });
      })
      .catch(fail); // 腳本載不到（離線、被擋）
    return () => {
      cancelled = true;
      if (widgetId.current && window.turnstile) window.turnstile.remove(widgetId.current);
    };
  }, []);

  useImperativeHandle(ref, () => ({
    getToken: () =>
      new Promise<string>((resolve, reject) => {
        const reset = () => {
          if (widgetId.current && window.turnstile) window.turnstile.reset(widgetId.current);
        };
        if (failed.current) {
          // 上次失敗：重設 widget 讓下次可以重試，這次先回報失敗
          failed.current = false;
          reset();
          return reject(new Error("turnstile failed"));
        }
        const use = (tk: string) => {
          // token 只能用一次：用掉後重設，準備下一次
          token.current = null;
          reset();
          resolve(tk);
        };
        if (token.current) return use(token.current);
        const waiter: Waiter = { resolve: use, reject };
        waiters.current.push(waiter);
        setTimeout(() => {
          waiters.current = waiters.current.filter((w) => w !== waiter);
          reject(new Error("turnstile timeout"));
        }, 30000);
      }),
  }));

  return <div ref={box} className="flex justify-center" />;
});
