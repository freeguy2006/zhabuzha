-- 社群回報號碼表：由 Cofacts 開放資料（CC BY-SA 4.0）彙整（scripts/import-cofacts-phones.mjs）
-- 只存號碼、出現次數、Cofacts 文章編號與日期，不存任何訊息原文。
create table public.phone_reports (
  digits          text primary key check (digits ~ '^(0[0-9]{8,9}|\+[0-9]{8,15})$'),
  kind            text not null check (kind in ('mobile', 'landline', 'premium', 'foreign')),
  rumor_count     integer not null check (rumor_count > 0),   -- 出現在幾則 Cofacts 查核為「含有不實訊息」的回報
  not_rumor_count integer not null default 0 check (not_rumor_count >= 0),
  article_ids     text[] not null default '{}',               -- 最近幾則回報的 Cofacts 文章編號（連到 cofacts.tw/article/<id>）
  last_seen       date,
  hidden          boolean not null default false,             -- 號碼所有人申請移除後設為 true；重新匯入不會改回
  imported_at     timestamptz not null default now()
);
comment on table public.phone_reports is
  '由 Cofacts 真的假的開放資料彙整的號碼出現次數（CC BY-SA 4.0）。本編輯資料取自「Cofacts 真的假的」訊息回報機器人與查證協作社群';

alter table public.phone_reports enable row level security;
revoke all on public.phone_reports from anon, authenticated;
grant select, insert, update, delete on public.phone_reports to service_role;
