-- Daily AI call caps for the igno-api Edge Function.
-- Only the function (service_role) may call igno_ai_take; anon cannot.
create table if not exists public.ai_usage (
  day date not null,
  ip text not null,
  calls int not null default 0,
  primary key (day, ip)
);
alter table public.ai_usage enable row level security;

create or replace function public.igno_ai_take(p_ip text, p_ip_limit int, p_global_limit int)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  d date := (now() at time zone 'Asia/Seoul')::date;
  total int;
  mine int;
begin
  perform pg_advisory_xact_lock(hashtext('igno_ai_take'));
  select coalesce(sum(calls), 0) into total from ai_usage where day = d;
  if total >= p_global_limit then return 'global_limit'; end if;
  select calls into mine from ai_usage where day = d and ip = p_ip;
  if coalesce(mine, 0) >= p_ip_limit then return 'ip_limit'; end if;
  insert into ai_usage(day, ip, calls) values (d, p_ip, 1)
    on conflict (day, ip) do update set calls = ai_usage.calls + 1;
  return 'ok';
end $$;

revoke all on function public.igno_ai_take(text, int, int) from public, anon, authenticated;
grant execute on function public.igno_ai_take(text, int, int) to service_role;

-- 오늘 사용량 확인
-- select day, count(*) as ips, sum(calls) as calls from ai_usage group by day order by day desc;
