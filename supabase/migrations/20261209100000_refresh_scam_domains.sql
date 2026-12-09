-- 詐不詐：165 涉詐網域每日自動更新（T05）
-- 由資料庫自己下載政府開放資料 CSV 並 upsert，不需要把秘密金鑰放到外部排程。

create extension if not exists http with schema extensions;
create extension if not exists pg_cron;

-- http 函式只給內部排程用：收回公開角色的執行權限，避免被當成 SSRF 跳板
do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'extensions' and p.proname like 'http%'
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
  end loop;
end;
$$;

-- 不對外公開的 schema：放排程函式與執行紀錄
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table private.job_runs (
  id           bigint generated always as identity primary key,
  job          text not null,
  started_at   timestamptz not null default now(),
  finished_at  timestamptz,
  ok           boolean,
  detail       text
);

create or replace function private.refresh_scam_domains ()
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_url constant text :=
    'https://opdadm.moi.gov.tw/api/v1/no-auth/resource/api/dataset/29E8E643-88ED-4952-B21E-BD42A3B7108C/resource/335367C1-12D9-4301-8614-7AA8448FCBCB/download';
  v_run   bigint;
  v_resp  extensions.http_response;
  v_rows  int;
  v_msg   text;
begin
  insert into private.job_runs (job) values ('refresh_scam_domains') returning id into v_run;

  begin
    perform extensions.http_set_curlopt('CURLOPT_TIMEOUT', '180');
    select * into v_resp from extensions.http_get(v_url);
    if v_resp.status <> 200 then
      raise exception 'HTTP status %', v_resp.status;
    end if;

    with lines as (
      select t.line
      from regexp_split_to_table(replace(v_resp.content, chr(65279), ''), E'\r?\n')
             with ordinality as t (line, n)
      where t.n > 1 and t.line <> ''
    ),
    parsed as (
      select split_part(line, ',', 1) as ym,
             split_part(line, ',', 2) as raw_domain,
             split_part(line, ',', 3) as site_type
      from lines
    ),
    normalized as (
      select
        regexp_replace(
          regexp_replace(
            split_part(split_part(
              regexp_replace(lower(regexp_replace(raw_domain, '[[:space:]"]', '', 'g')), '^https?://', ''),
            '/', 1), ':', 1),
          '^www\.', ''),
        '\.$', '') as domain,
        nullif(site_type, '') as site_type,
        nullif(ym, '') as ym
      from parsed
    ),
    dedup as (
      select distinct on (domain) domain, site_type, ym
      from normalized
      where domain ~ '^[a-z0-9-]+(\.[a-z0-9-]+)+$'
      order by domain, ym desc nulls last
    )
    insert into public.scam_domains as s (domain, site_type, reported_ym)
    select domain, site_type, ym from dedup
    on conflict (domain) do update
      set site_type   = excluded.site_type,
          reported_ym = greatest(s.reported_ym, excluded.reported_ym),
          last_seen   = current_date;

    get diagnostics v_rows = row_count;
    v_msg := v_rows || ' domains upserted';
    update private.job_runs set finished_at = now(), ok = true, detail = v_msg where id = v_run;
    return v_msg;
  exception when others then
    update private.job_runs set finished_at = now(), ok = false, detail = sqlerrm where id = v_run;
    return 'failed: ' || sqlerrm;
  end;
end;
$$;

revoke execute on function private.refresh_scam_domains () from public, anon, authenticated;

-- 每天台灣時間 03:30 更新（UTC 19:30）；04:00 清掉 3 天前的限流紀錄
select cron.schedule('refresh-scam-domains', '30 19 * * *', 'select private.refresh_scam_domains()');
select cron.schedule(
  'cleanup-rate-limits',
  '0 20 * * *',
  $$delete from public.rate_limits where day < (now() at time zone 'Asia/Taipei')::date - 3$$
);
