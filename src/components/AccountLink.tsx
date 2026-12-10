"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { t } from "@/lib/i18n/zh-TW";
import { authAvailable, browserClient } from "@/lib/supabase/browser";

// 頂部的「登入／我的紀錄」。只用來決定顯示哪個連結，真正的權限檢查在伺服器與資料庫（RLS）。
export function AccountLink() {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);

  useEffect(() => {
    if (!authAvailable) return;
    const supabase = browserClient();
    let alive = true;
    supabase.auth.getSession().then(({ data }) => alive && setSignedIn(Boolean(data.session)));
    const { data } = supabase.auth.onAuthStateChange((_e, session) => setSignedIn(Boolean(session)));
    return () => {
      alive = false;
      data.subscription.unsubscribe();
    };
  }, []);

  if (!authAvailable || signedIn === null) return <span className="w-16" aria-hidden />;
  return (
    <Link
      href={signedIn ? "/history" : "/login"}
      className="whitespace-nowrap rounded-full px-2 py-2 text-sm font-semibold text-brand underline-offset-4 hover:underline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-brand"
    >
      {signedIn ? t.nav.history : t.nav.login}
    </Link>
  );
}
