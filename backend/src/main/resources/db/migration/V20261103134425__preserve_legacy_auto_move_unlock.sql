-- 배포 전에 2단계 생활 미션을 진행하던 이용자는 이미 자동 길안내를 쓰고 있었다.
-- 새 2단계(첫 자동차)로 되돌리지 않고 같은 미션을 3단계에서 이어 가게 해 잠금을 회귀시키지 않는다.
INSERT INTO main_story_step_completions(player_id, story_version, chapter, step_code, evidence_json)
SELECT player_id, story_version, 2, 'CREATE_STARTER_VEHICLE', '{"verifiedBy":"legacy_chapter_two"}'::jsonb
  FROM main_story_progress
 WHERE current_chapter = 2
ON CONFLICT(player_id, story_version, step_code) DO NOTHING;

UPDATE main_story_progress
   SET current_chapter = 3,
       max_reached_chapter = GREATEST(max_reached_chapter, 3),
       updated_at = now()
 WHERE current_chapter = 2;
