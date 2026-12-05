-- 운영자 전용 조회 (Supabase SQL Editor). 팀 테스트(is_test) 제외.

-- 1) 채널별 퍼널: 랜딩 → 시작 → 단계별 → 결과 카드 (고유 참여자 기준)
with v as (select channel, count(distinct participant_id) landing from events where action='landing_view' group by channel),
     r as (select channel, count(distinct participant_id) started,
                  count(distinct participant_id) filter (where last_success_step>=1) s1_brief,
                  count(distinct participant_id) filter (where last_success_step>=2) s2_data,
                  count(distinct participant_id) filter (where last_success_step>=3) s3_twist,
                  count(distinct participant_id) filter (where last_success_step>=4) s4_report,
                  count(distinct participant_id) filter (where completed) s5_card
           from runs where not is_test group by channel)
select coalesce(v.channel,r.channel) channel, v.landing, r.* from v full join r using (channel) order by 1;

-- 2) 막힘: 단계별 실패 사유
select e.step, e.action, e.reason_code, count(*) n, count(distinct e.run_id) runs
from events e join runs u using (run_id)
where not u.is_test and e.result='fail' group by 1,2,3 order by 1, n desc;

-- 3) 이탈: 마지막 활동 후 24시간 지나도 미완주 = 잠정 이탈, 그 외 미완주 = 관찰 중
select run_id, channel, last_success_step, current_step, last_activity_at,
       case when completed then '완주' when last_activity_at < now()-interval '24 hours' then '잠정 이탈' else '관찰 중' end status
from runs where not is_test order by last_activity_at desc;

-- 4) 한 시도의 경로 재구성
-- select server_at, step, action, result, reason_code, payload from events where run_id = '<run_id>' order by server_at;

-- 5) 매일 점검 (12/6~12/11): 오늘 시작·완주, 저장 실패 신호
select date_trunc('day', started_at at time zone 'Asia/Seoul') day, channel,
       count(*) started, count(*) filter (where completed) completed
from runs where not is_test group by 1,2 order by 1 desc, 2;
-- 단계별 마지막 성공 분포 (어디서 멈췄나)
select last_success_step, count(*) from runs where not is_test and not completed group by 1 order by 1;
-- 이어하기 사용 수
select count(distinct run_id) resumed_runs from events e join runs r using(run_id) where not r.is_test and e.action='resume';

-- 6) 완주 설문 집계 (취업 활용 의향 = 'yes' 비율, 분모는 설문 응답 완주자)
select count(*) responses,
       round(100.0*count(*) filter (where answers->>'use'='yes')/nullif(count(*),0),1) use_yes_pct,
       count(*) filter (where answers->>'difficulty'='hard') hard,
       count(*) filter (where (answers->>'interview_ok')::boolean) interview_ok
from feedback f join runs r using(run_id) where not r.is_test;
select answers->>'grade' grade, answers->>'major' major, count(*) from feedback f join runs r using(run_id) where not r.is_test group by 1,2 order by 3 desc;
-- 인터뷰 후보 (동의자만, 완주자 중) — 중단자 인터뷰는 모집 채널에서 직접 섭외
select f.server_at, r.channel, f.answers->>'contact' contact, f.answers->>'use' use, f.answers->>'confusing' confusing
from feedback f join runs r using(run_id) where not r.is_test and (f.answers->>'interview_ok')::boolean order by 1;

-- 7) 12/12 제출용 한 장 요약 — 집계 마감 시각을 :cutoff 에 넣어 실행 (예: '2026-12-12 18:00+09')
with r as (select * from runs where not is_test and started_at <= timestamptz '2026-12-12 18:00+09'),
v as (select count(distinct participant_id) n from events where action='landing_view' and server_at <= timestamptz '2026-12-12 18:00+09'
      and participant_id not in (select participant_id from runs where is_test))
select (select n from v) landing,
       count(distinct participant_id) started,
       count(distinct participant_id) filter (where last_success_step>=1) step1,
       count(distinct participant_id) filter (where last_success_step>=2) step2,
       count(distinct participant_id) filter (where last_success_step>=3) step3,
       count(distinct participant_id) filter (where last_success_step>=4) step4,
       count(distinct participant_id) filter (where completed) completed,
       round(100.0*count(distinct participant_id) filter (where completed)/nullif(count(distinct participant_id),0),1) completion_pct
from r;
