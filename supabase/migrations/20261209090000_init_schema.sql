-- 詐不詐：初始資料表（T04）
-- 原則：所有表都開 RLS，且收回 anon / authenticated 的權限。
-- 第一階段只有伺服器（service_role，秘密金鑰）能存取；瀏覽器無法直接讀寫任何表。

create extension if not exists vector with schema extensions;

-- ---------------------------------------------------------------
-- 165 涉詐網域（來源：政府資料開放平臺 #176455，每日更新）
-- ---------------------------------------------------------------
create table public.scam_domains (
  domain       text primary key check (domain = lower(domain)),
  site_type    text,                 -- 網站性質（原始欄位）
  reported_ym  text,                 -- 民國年月（原始欄位，例：11312）
  first_seen   date not null default current_date,
  last_seen    date not null default current_date
);
comment on table public.scam_domains is '165 遭停止解析涉詐網站，政府資料開放授權條款第 1 版';

-- ---------------------------------------------------------------
-- RAG 知識庫：165 闢謠文章與切塊向量
-- 向量維度 768（Gemini embedding 以 output_dimensionality=768 產生）
-- ---------------------------------------------------------------
create table public.kb_documents (
  id            bigint generated always as identity primary key,
  source        text not null,       -- 例：165闢謠專區
  title         text not null,
  url           text,
  published_at  date,
  created_at    timestamptz not null default now(),
  unique (source, title)
);

create table public.kb_chunks (
  id           bigint generated always as identity primary key,
  document_id  bigint not null references public.kb_documents (id) on delete cascade,
  chunk_index  int not null,
  content      text not null,
  embedding    extensions.vector(768),
  unique (document_id, chunk_index)
);
create index kb_chunks_document_id_idx on public.kb_chunks (document_id);
create index kb_chunks_embedding_idx on public.kb_chunks
  using hnsw (embedding extensions.vector_cosine_ops);

-- 相似度檢索（只給伺服器呼叫）
create function public.match_kb_chunks (
  query_embedding extensions.vector(768),
  match_count int default 3
)
returns table (
  chunk_id bigint,
  document_id bigint,
  title text,
  url text,
  content text,
  similarity double precision
)
language sql stable
security invoker
set search_path = ''
as $$
  select c.id, d.id, d.title, d.url, c.content,
         1 - (c.embedding operator(extensions.<=>) query_embedding) as similarity
  from public.kb_chunks c
  join public.kb_documents d on d.id = c.document_id
  where c.embedding is not null
  order by c.embedding operator(extensions.<=>) query_embedding
  limit least(match_count, 10);
$$;

-- ---------------------------------------------------------------
-- 每日次數限制：subject_hash 是「加鹽 HMAC 後的 IP」，不存原始 IP
-- ---------------------------------------------------------------
create table public.rate_limits (
  bucket        text not null check (bucket in ('analyze', 'chat')),
  subject_hash  text not null,
  day           date not null,
  count         int not null default 0,
  primary key (bucket, subject_hash, day)
);

-- 原子性加一並回報是否超過上限（以台灣時間切日）
create function public.increment_rate_limit (
  p_bucket text,
  p_subject text,
  p_limit int
)
returns table (allowed boolean, current_count int)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_count int;
begin
  insert into public.rate_limits (bucket, subject_hash, day, count)
  values (p_bucket, p_subject, (now() at time zone 'Asia/Taipei')::date, 1)
  on conflict (bucket, subject_hash, day)
  do update set count = public.rate_limits.count + 1
  returning public.rate_limits.count into v_count;

  return query select v_count <= p_limit, v_count;
end;
$$;

-- ---------------------------------------------------------------
-- 匿名使用統計：不含任何訊息內容或可識別資訊
-- ---------------------------------------------------------------
create table public.usage_stats (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  input_kind  text not null check (input_kind in ('text', 'image', 'url', 'mixed')),
  outcome     text not null check (outcome in ('ok', 'rate_limited', 'error', 'invalid')),
  risk_level  text check (risk_level in ('high', 'caution', 'low', 'unknown')),
  risk_score  smallint check (risk_score between 0 and 100),
  scam_type   text,
  provider    text check (provider in ('groq', 'gemini')),
  latency_ms  int
);
create index usage_stats_created_at_idx on public.usage_stats (created_at);

-- ---------------------------------------------------------------
-- 權限：開 RLS、不建任何 policy、收回公開角色權限
-- ---------------------------------------------------------------
alter table public.scam_domains enable row level security;
alter table public.kb_documents enable row level security;
alter table public.kb_chunks    enable row level security;
alter table public.rate_limits  enable row level security;
alter table public.usage_stats  enable row level security;

revoke all on public.scam_domains, public.kb_documents, public.kb_chunks,
              public.rate_limits, public.usage_stats
  from anon, authenticated;
grant select, insert, update, delete on public.scam_domains, public.kb_documents,
              public.kb_chunks, public.rate_limits, public.usage_stats
  to service_role;

revoke execute on function public.match_kb_chunks (extensions.vector, int) from public, anon, authenticated;
revoke execute on function public.increment_rate_limit (text, text, int) from public, anon, authenticated;
grant execute on function public.match_kb_chunks (extensions.vector, int) to service_role;
grant execute on function public.increment_rate_limit (text, text, int) to service_role;
