-- first_car_seven_spot_walk
-- docs/1101todo리스트.md #11 #13: 3장은 서울 7개 스팟 시계방향 두 발 레이스 → 면허 → 냥을 내고 첫 차 → 일반전 → 아이템전.
-- 진행 중인 3장 진행자를 새 순서로 옮긴다. 완료 기록 · 보상 · 면허 · 차는 건드리지 않는다
-- (StoryProgressionService.reconcile 도 SAVE_FOR_FIRST_CAR 를 같은 자리로 옮기므로 배포 순서와 무관).

-- 1) 두 발 레이스 도중: 예전 코스 체크인 기록을 지우고 새 코스(중랑장미공원)부터 다시 달린다.
DELETE FROM main_story_step_completions c
 USING main_story_progress p
 WHERE c.player_id=p.player_id AND c.story_version=1
   AND p.current_chapter=3 AND p.current_step='WALKING_CHALLENGE'
   AND c.step_code IN ('WALKING_START','WALKING_WORLDCUP','WALKING_EUNPYEONG','WALKING_GYEONGBOK','WALKING_GYEONGDONG','WALKING_ROSEPARK');

-- 2) 첫 차 저축 단계는 없어졌다 → 차 사기.
--    예전 순서로 면허 뒤 첫 레이스를 기다리던 진행자도 이제 차를 먼저 산다 (이미 달린 레이스는 차를 산 뒤 일반전으로 인정).
UPDATE main_story_progress
   SET current_step='RECEIVE_FIRST_VEHICLE', consecutive_failures=0, assist_level=0, updated_at=now()
 WHERE current_chapter=3 AND current_step IN ('SAVE_FOR_FIRST_CAR','COMPLETE_FIRST_RACE');
