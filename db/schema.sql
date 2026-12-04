-- IGNO 해커톤 MVP 데이터 스키마 (v1, 2026-12-04)
-- 테이블 3개: runs / events / feedback. 브라우저는 테이블에 직접 접근하지 못하고 RPC 함수로만 기록한다.
-- 행동 로그에 이름·연락처·보고서 원문은 넣지 않는다.

create extension if not exists pgcrypto;

create table if not exists public.runs (
  run_id            uuid primary key,
  participant_id    uuid not null,              -- 익명 참여 ID (브라우저 localStorage)
  channel           text not null default 'direct', -- 모집 채널 (?ch=)
  scenario_version  text not null,
  is_test           boolean not null default false, -- 팀 테스트 (?test=1) → 고객 집계 제외
  current_step      int not null default 1,
  last_success_step int not null default 0,
  completed         boolean not null default false,
  started_at        timestamptz not null default now(),
  last_activity_at  timestamptz not null default now(),
  completed_at      timestamptz,
  user_agent        text
);
create index if not exists runs_participant_idx on public.runs(participant_id);

create table if not exists public.events (
  event_id       uuid primary key,              -- 클라이언트 생성 → 같은 요청 재전송 시 중복 저장 안 됨
  run_id         uuid references public.runs(run_id),
  participant_id uuid not null,
  channel        text,
  step           int,
  action         text not null,                 -- 예: landing_view, run_start, step_enter, fix_null, twist_choice, report_submit, result_card_view
  result         text,                          -- success / fail / info
  reason_code    text,                          -- 실패 사유 코드
  payload        jsonb not null default '{}'::jsonb,
  client_at      timestamptz,
  server_at      timestamptz not null default now()
);
create index if not exists events_run_idx on public.events(run_id, server_at);

create table if not exists public.feedback (
  feedback_id uuid primary key,
  run_id      uuid references public.runs(run_id),
  answers     jsonb not null,
  server_at   timestamptz not null default now()
);

alter table public.runs     enable row level security;
alter table public.events   enable row level security;
alter table public.feedback enable row level security;
-- 정책 없음 = anon은 직접 select/insert 불가. 아래 security definer 함수만 허용.

-- 랜딩 방문 등 시도(run) 이전 이벤트
create or replace function public.igno_log_visit(p_event_id uuid, p_participant_id uuid, p_channel text, p_action text, p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare n int;
begin
  insert into events(event_id, participant_id, channel, action, result, payload, client_at)
  values (p_event_id, p_participant_id, left(coalesce(p_channel,'direct'),40), left(p_action,40), 'info', coalesce(p_payload,'{}'::jsonb), now())
  on conflict (event_id) do nothing;
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'duplicate', n = 0);
end $$;

-- 시도 시작: 같은 run_id로 다시 와도 시작은 1번만 기록
create or replace function public.igno_start_run(p_run_id uuid, p_event_id uuid, p_participant_id uuid, p_channel text, p_scenario_version text, p_is_test boolean, p_user_agent text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare n int;
begin
  insert into runs(run_id, participant_id, channel, scenario_version, is_test, user_agent)
  values (p_run_id, p_participant_id, left(coalesce(p_channel,'direct'),40), left(p_scenario_version,20), coalesce(p_is_test,false), left(p_user_agent,300))
  on conflict (run_id) do nothing;
  get diagnostics n = row_count;
  insert into events(event_id, run_id, participant_id, channel, step, action, result, client_at)
  values (p_event_id, p_run_id, p_participant_id, left(coalesce(p_channel,'direct'),40), 1, 'run_start', 'success', now())
  on conflict (event_id) do nothing;
  return jsonb_build_object('ok', true, 'new_run', n = 1);
end $$;

-- 행동 기록 + 진행 상태 갱신을 한 트랜잭션으로. p_complete_step 이 있으면 그 단계 완료 처리.
create or replace function public.igno_log_event(p_event_id uuid, p_run_id uuid, p_step int, p_action text, p_result text, p_reason_code text, p_payload jsonb, p_complete_step int default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r runs%rowtype; n int;
begin
  select * into r from runs where run_id = p_run_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'unknown_run');
  end if;
  insert into events(event_id, run_id, participant_id, channel, step, action, result, reason_code, payload, client_at)
  values (p_event_id, p_run_id, r.participant_id, r.channel, p_step, left(p_action,40), left(p_result,20), left(p_reason_code,40), coalesce(p_payload,'{}'::jsonb), now())
  on conflict (event_id) do nothing;
  get diagnostics n = row_count;
  if n = 1 then
    update runs set
      last_activity_at  = now(),
      current_step      = greatest(current_step, coalesce(p_step, current_step)),
      last_success_step = greatest(last_success_step, coalesce(p_complete_step, 0)),
      completed         = completed or p_action = 'result_card_view',
      completed_at      = case when p_action = 'result_card_view' and completed_at is null then now() else completed_at end
    where run_id = p_run_id
    returning * into r;
  end if;
  return jsonb_build_object('ok', true, 'duplicate', n = 0, 'current_step', r.current_step, 'last_success_step', r.last_success_step, 'completed', r.completed);
end $$;

create or replace function public.igno_submit_feedback(p_feedback_id uuid, p_run_id uuid, p_answers jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  insert into feedback(feedback_id, run_id, answers) values (p_feedback_id, p_run_id, p_answers)
  on conflict (feedback_id) do nothing;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.igno_log_visit, public.igno_start_run, public.igno_log_event, public.igno_submit_feedback from public;
grant execute on function public.igno_log_visit, public.igno_start_run, public.igno_log_event, public.igno_submit_feedback to anon, authenticated;
