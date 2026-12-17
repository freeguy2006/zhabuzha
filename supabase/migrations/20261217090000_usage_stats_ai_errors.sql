-- 詐不詐：匿名統計加上失敗原因與實際使用的模型，方便分辨「額度滿」與「Gemini 過載」
-- 只存固定代碼與模型名稱，不含訊息內容
alter table public.usage_stats
  add column error_code  text check (length(error_code) <= 40),
  add column ai_model    text check (length(ai_model) <= 60),
  add column ai_failures text check (length(ai_failures) <= 400);
comment on column public.usage_stats.error_code  is '失敗時回給使用者的錯誤代碼，例如 ai_unavailable、ai_quota';
comment on column public.usage_stats.ai_model    is '最後成功的 Gemini 模型；和主要模型不同代表用了備用模型';
comment on column public.usage_stats.ai_failures is 'Gemini 失敗紀錄，例如 gemini-flash-lite-latest:http_503x2';
