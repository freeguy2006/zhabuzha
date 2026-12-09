-- 詐不詐：網址黑名單加入數位發展部數位產業署「聲請詐騙網域名稱停止解析網址清單」
-- 來源：https://data.gov.tw/dataset/165027（政府資料開放授權條款－第 1 版），每日自動更新

alter table public.scam_domains
  add column sources text[] not null default '{165}',
  add column note text; -- 數位發展部清單的「一頁式數位經濟詐騙網站」欄（偽冒對象說明）

comment on table public.scam_domains is
  '政府公布的涉詐網域：165 遭停止解析涉詐網站、數位發展部聲請停止解析網址清單（政府資料開放授權條款第 1 版）';
comment on column public.scam_domains.sources is '來源清單：165、moda';

-- 165 清單：與原本相同，只多維護 sources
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
    insert into public.scam_domains as s (domain, site_type, reported_ym, sources)
    select domain, site_type, ym, array['165'] from dedup
    on conflict (domain) do update
      set site_type   = excluded.site_type,
          reported_ym = greatest(s.reported_ym, excluded.reported_ym),
          sources     = case when '165' = any (s.sources) then s.sources else s.sources || array['165'] end,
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

-- 數位發展部清單（JSON 陣列，欄位：網域名稱、偽冒網址、一頁式數位經濟詐騙網站、停止解析日期…）
create or replace function private.refresh_moda_scam_domains ()
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_url constant text := 'https://www-api.moda.gov.tw/OpenData/Files/16352';
  v_run   bigint;
  v_resp  extensions.http_response;
  v_rows  int;
  v_msg   text;
begin
  insert into private.job_runs (job) values ('refresh_moda_scam_domains') returning id into v_run;

  begin
    perform extensions.http_set_curlopt('CURLOPT_TIMEOUT', '180');
    select * into v_resp from extensions.http_get(v_url);
    if v_resp.status <> 200 then
      raise exception 'HTTP status %', v_resp.status;
    end if;

    with items as (
      select e
      from jsonb_array_elements(replace(v_resp.content, chr(65279), '')::jsonb) as e
    ),
    normalized as (
      select
        regexp_replace(
          regexp_replace(
            split_part(split_part(
              regexp_replace(
                lower(regexp_replace(coalesce(nullif(e ->> '網域名稱', ''), e ->> '偽冒網址'), '[[:space:]"]', '', 'g')),
                '^https?://', ''),
            '/', 1), ':', 1),
          '^www\.', ''),
        '\.$', '') as domain,
        nullif(left(e ->> '一頁式數位經濟詐騙網站', 200), '') as note,
        e ->> '停止解析日期' as stopped
      from items
    ),
    dedup as (
      select distinct on (domain) domain, note
      from normalized
      where domain ~ '^[a-z0-9-]+(\.[a-z0-9-]+)+$'
      order by domain, stopped desc nulls last
    )
    insert into public.scam_domains as s (domain, sources, note)
    select domain, array['moda'], note from dedup
    on conflict (domain) do update
      set sources   = case when 'moda' = any (s.sources) then s.sources else s.sources || array['moda'] end,
          note      = coalesce(excluded.note, s.note),
          last_seen = current_date;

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

revoke execute on function private.refresh_moda_scam_domains () from public, anon, authenticated;

-- 每天台灣時間 03:40 更新（UTC 19:40），錯開 165 清單的 03:30
select cron.schedule('refresh-moda-scam-domains', '40 19 * * *', 'select private.refresh_moda_scam_domains()');
