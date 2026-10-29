-- player_profiles_story
-- ============================================================================
--  메인 스토리 v2 S3: 고향 친구 개인화 프로필 (main-story-v2.md 0-8 F24 · 5-2)
--
--  새 테이블 대신 player_profiles 에 story jsonb 칸을 둔다. 모든 주민이 함께 보는 칸이다.
--  모양은 서버(StoryProfileService)가 정한다: nickname · memory · hobby · rest · food · dream ·
--  dreamMood · reason · mbti · travel (+ 내부 reunionDone). 설정 화면에서 보고 · 고치고 · 지운다.
--  행이 없는 플레이어는 처음 저장할 때 행을 만든다 (upsert).
--
--  REUNION_TALK 단계는 김싸피에게 말을 걸 때(ARRIVE_GWANGHWAMUN) 새로 들어간다.
--  이미 1장 시작을 지난 플레이어는 단계를 옮기지 않으므로 진행 이전은 필요 없다.
-- ============================================================================

ALTER TABLE player_profiles ADD COLUMN story JSONB NOT NULL DEFAULT '{}';
