-- restore_exploration_first_story
-- Restore the original exploration-first chapter one. Applied migrations stay immutable;
-- this migration reverses the Gangnam errand for new players and resets QA/operator progress.
ALTER TABLE main_story_progress
    ALTER COLUMN current_step SET DEFAULT 'ARRIVE_GWANGHWAMUN';

CREATE TEMP TABLE qa_story_players ON COMMIT DROP AS
SELECT p.id AS player_id
  FROM players p
  JOIN accounts a ON a.id=p.account_id
 WHERE p.beta_tester OR a.role='ADMIN';

DELETE FROM main_story_completion_acknowledgements a
 USING qa_story_players q
 WHERE a.player_id=q.player_id;

DELETE FROM main_story_step_completions s
 USING qa_story_players q
 WHERE s.player_id=q.player_id;

DELETE FROM player_place_discoveries d
 USING qa_story_players q
 WHERE d.player_id=q.player_id;

INSERT INTO player_place_discoveries(player_id,place_code,discovery_source,source_ref)
SELECT q.player_id,'gwanghwamun','STORY','QA_RESET'
  FROM qa_story_players q
  JOIN story_discoverable_places p ON p.place_code='gwanghwamun'
ON CONFLICT(player_id,place_code) DO NOTHING;

INSERT INTO main_story_progress(player_id,story_version,enrollment_type,status,current_chapter,current_step,
                                consecutive_failures,assist_level,started_at,completed_at,updated_at)
SELECT player_id,1,'OPT_IN','ACTIVE',1,'ARRIVE_GWANGHWAMUN',0,0,now(),NULL,now()
  FROM qa_story_players
ON CONFLICT(player_id) DO UPDATE SET
  story_version=1,enrollment_type='OPT_IN',status='ACTIVE',current_chapter=1,
  current_step='ARRIVE_GWANGHWAMUN',consecutive_failures=0,assist_level=0,
  started_at=now(),completed_at=NULL,updated_at=now();

-- Preserve already granted economic rewards. Their idempotency records prevent a QA reset
-- from minting the same coins, treasures, or vehicles again while the story is replayed.

DELETE FROM main_story_step_completions
 WHERE chapter=1
   AND step_code IN ('MEET_GANGNAM_LOCAL','CHECK_COEX_POSTER',
                     'REPORT_TO_GANGNAM_LOCAL','REPORT_GANGNAM_ERRAND');

UPDATE main_story_progress
   SET current_step = CASE
       WHEN current_step IN ('ARRIVE_GANGNAM','TALK_TO_GANGNAM_LOCAL','CHECK_COEX_POSTER',
                             'RETURN_TO_GANGNAM_LOCAL','RETURN_TO_KIMSSAFY')
         THEN 'ARRIVE_GWANGHWAMUN'
       ELSE current_step
   END,
   updated_at=now()
 WHERE current_chapter=1 AND status='ACTIVE';
