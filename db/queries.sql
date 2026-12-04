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
