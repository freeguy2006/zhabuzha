-- 登入者的判讀紀錄（T21）。只存報告，不存訊息原文與截圖；文字欄位在伺服器寫入前已遮蔽個資。
-- 寫入只由伺服器（service_role）進行，使用者無法偽造報告；使用者只能讀取、刪除自己的紀錄。
-- 刪除帳號時（auth.users 刪除）紀錄一併刪除（on delete cascade）。
create table public.reports (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  created_at  timestamptz not null default now(),
  input_kind  text not null check (input_kind in ('text', 'image', 'url', 'mixed', 'phone')),
  level       text not null check (level in ('high', 'caution', 'low', 'unknown')),
  score       smallint not null check (score between 0 and 100),
  scam_type   text not null check (char_length(scam_type) <= 40),
  verdict     text not null check (char_length(verdict) <= 300),
  reasons     text[] not null default '{}' check (cardinality(reasons) <= 8),
  advice      text[] not null default '{}' check (cardinality(advice) <= 8),
  quotes      text[] not null default '{}' check (cardinality(quotes) <= 10)
);
create index reports_user_created_idx on public.reports (user_id, created_at desc);

alter table public.reports enable row level security;
revoke all on public.reports from anon, authenticated;
grant select, delete on public.reports to authenticated;
grant select, insert, update, delete on public.reports to service_role;

create policy "使用者讀取自己的紀錄" on public.reports
  for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "使用者刪除自己的紀錄" on public.reports
  for delete to authenticated
  using ((select auth.uid()) = user_id);

comment on table public.reports is '登入者的判讀紀錄：只存報告（等級、分數、類型、結論、理由、建議、遮蔽後可疑句），不存原文與截圖';
