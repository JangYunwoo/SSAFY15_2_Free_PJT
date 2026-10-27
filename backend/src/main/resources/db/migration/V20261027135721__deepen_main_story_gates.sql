-- 아직 자동차를 만들기 전인 3단계 주민은 새 도보 레이스부터 이어 간다.
UPDATE main_story_progress p
   SET current_step='WALKING_CHALLENGE', updated_at=now()
 WHERE current_chapter=3 AND current_step='CREATE_FIRST_VEHICLE'
   AND NOT EXISTS (
       SELECT 1 FROM main_story_step_completions s
        WHERE s.player_id=p.player_id AND s.story_version=p.story_version
          AND s.step_code='CREATE_FIRST_VEHICLE'
   );

-- 초대까지 했지만 부탁을 아직 끝내지 않은 4단계 주민은 AI 주민 대화를 먼저 체험한다.
UPDATE main_story_progress p
   SET current_step='TALK_WITH_AI_NPC', updated_at=now()
 WHERE current_chapter=4 AND current_step='BUILD_NPC_AFFECTION'
   AND EXISTS (
       SELECT 1 FROM main_story_step_completions s
        WHERE s.player_id=p.player_id AND s.story_version=p.story_version
          AND s.step_code='INVITE_NPC_HOME'
   )
   AND NOT EXISTS (
       SELECT 1 FROM main_story_step_completions s
        WHERE s.player_id=p.player_id AND s.story_version=p.story_version
          AND s.step_code IN ('TALK_WITH_AI_NPC','BUILD_NPC_AFFECTION')
   );
