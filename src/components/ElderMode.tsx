"use client";

import { useSyncExternalStore } from "react";
import { t } from "@/lib/i18n/zh-TW";

// 長輩模式：大字高對比（報告所有人預設就是簡單版）。偏好存在瀏覽器 localStorage，不送伺服器。
// 狀態以 <html class="elder"> 為準：layout 的小段 script 在第一次繪製前套用，這裡負責讀取與切換。
const KEY = "zbz-elder";
const listeners = new Set<() => void>();

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

function setElder(on: boolean) {
  document.documentElement.classList.toggle("elder", on);
  try {
    localStorage.setItem(KEY, on ? "1" : "0");
  } catch {}
  listeners.forEach((l) => l());
}

export function useElder() {
  const elder = useSyncExternalStore(
    subscribe,
    () => document.documentElement.classList.contains("elder"),
    () => false,
  );
  return { elder, toggle: () => setElder(!elder) };
}

export function ElderToggle() {
  const { elder, toggle } = useElder();
  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={elder}
      className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-brand/30 bg-white px-3 py-2 text-sm font-semibold text-brand shadow-sm transition hover:bg-brand-soft focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-brand"
    >
      <span aria-hidden className={`relative inline-block h-5 w-9 rounded-full transition ${elder ? "bg-brand" : "bg-brand/25"}`}>
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${elder ? "left-[18px]" : "left-0.5"}`} />
      </span>
      <span>
        {t.nav.elder}
        {/* 窄螢幕只顯示「長輩模式」，開關狀態看開關本身（aria-pressed 也會告訴螢幕報讀器） */}
        <span className="max-[399px]:hidden">{elder ? t.nav.elderOnSuffix : t.nav.elderOffSuffix}</span>
      </span>
    </button>
  );
}
