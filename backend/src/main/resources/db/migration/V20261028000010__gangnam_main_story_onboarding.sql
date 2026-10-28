-- gangnam_main_story_onboarding
ALTER TABLE main_story_progress
    ALTER COLUMN current_step SET DEFAULT 'ARRIVE_GANGNAM';

INSERT INTO main_story_step_completions(player_id, story_version, chapter, step_code, evidence_json)
SELECT player_id, story_version, 1, 'MEET_KIMSSAFY', '{"migratedFrom":"legacy_chapter_one"}'::jsonb
  FROM main_story_progress
 WHERE current_chapter=1 AND current_step<>'ARRIVE_GWANGHWAMUN'
ON CONFLICT(player_id, story_version, step_code) DO NOTHING;

INSERT INTO main_story_step_completions(player_id, story_version, chapter, step_code, evidence_json)
SELECT player_id, story_version, 1, 'MEET_GANGNAM_LOCAL', '{"migratedFrom":"legacy_chapter_one"}'::jsonb
  FROM main_story_progress
 WHERE current_chapter=1
   AND current_step IN ('RETURN_AFTER_LOCAL','DISCOVER_FIRST_PLACE','RETURN_WITH_DISCOVERY')
ON CONFLICT(player_id, story_version, step_code) DO NOTHING;

INSERT INTO main_story_step_completions(player_id, story_version, chapter, step_code, evidence_json)
SELECT player_id, story_version, 1, 'CHECK_COEX_POSTER', '{"migratedFrom":"legacy_chapter_one"}'::jsonb
  FROM main_story_progress
 WHERE current_chapter=1 AND current_step='RETURN_WITH_DISCOVERY'
ON CONFLICT(player_id, story_version, step_code) DO NOTHING;

INSERT INTO main_story_step_completions(player_id, story_version, chapter, step_code, evidence_json)
SELECT player_id, story_version, 1, 'REPORT_TO_GANGNAM_LOCAL', '{"migratedFrom":"legacy_chapter_one"}'::jsonb
  FROM main_story_progress
 WHERE current_chapter=1 AND current_step='RETURN_WITH_DISCOVERY'
ON CONFLICT(player_id, story_version, step_code) DO NOTHING;

UPDATE main_story_progress
   SET current_step = CASE
       WHEN current_step='ARRIVE_GWANGHWAMUN' THEN 'ARRIVE_GANGNAM'
       WHEN current_step IN ('LEARN_CONTROLS','TOUR_GWANGHWAMUN','RETURN_AFTER_TOUR','OPEN_MAP','RETURN_AFTER_MAP','TALK_TO_LOCAL')
           THEN 'TALK_TO_GANGNAM_LOCAL'
       WHEN current_step IN ('RETURN_AFTER_LOCAL','DISCOVER_FIRST_PLACE') THEN 'CHECK_COEX_POSTER'
       WHEN current_step='RETURN_WITH_DISCOVERY' THEN 'RETURN_TO_KIMSSAFY'
       ELSE current_step
   END,
   updated_at=now()
 WHERE current_chapter=1 AND status='ACTIVE';
