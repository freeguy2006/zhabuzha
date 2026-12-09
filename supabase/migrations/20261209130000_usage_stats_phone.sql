-- 詐不詐：統計的輸入類型加入「phone」（只輸入電話號碼）
alter table public.usage_stats drop constraint usage_stats_input_kind_check;
alter table public.usage_stats
  add constraint usage_stats_input_kind_check
  check (input_kind in ('text', 'image', 'url', 'mixed', 'phone'));
