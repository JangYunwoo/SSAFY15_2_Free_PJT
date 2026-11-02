-- skip_removed_ai_story_steps
-- 2번작업 2단계: 레미 벽 낙서 · 김싸피 AI 대화 · AI 3D 창작을 메인 스토리 필수에서 뺐다.
-- 그 단계에 머문 진행자를 다음 유효 단계로 옮긴다. 완료 기록 · 보물 · 냥 보상은 건드리지 않는다
-- (지급도 회수도 없음). StoryProgressionService.reconcile 도 같은 이전을 하므로 배포 순서와 무관하다.

UPDATE main_story_progress
   SET current_step='SUBWAY_RIDE', consecutive_failures=0, assist_level=0, updated_at=now()
 WHERE current_chapter=1 AND current_step='FIRST_DOODLE';

-- 대출 상환을 마친 4장 진행자만 옮긴다. 상환 전 예전 진행자는 reconcile 의 대출 경로 이전이 맡는다.
UPDATE main_story_progress p
   SET current_step='BUILD_NPC_AFFECTION', consecutive_failures=0, assist_level=0, updated_at=now()
 WHERE p.current_chapter=4 AND p.current_step IN ('INVITE_NPC_HOME','TALK_WITH_AI_NPC')
   AND EXISTS (SELECT 1 FROM main_story_step_completions s
                WHERE s.player_id=p.player_id AND s.story_version=1 AND s.step_code='REPAY_STORY_LOAN');

UPDATE main_story_progress
   SET current_step='FULFILL_NPC_COMMISSION', consecutive_failures=0, assist_level=0, updated_at=now()
 WHERE current_chapter=5 AND current_step IN ('CREATE_2D_DESIGN','AI_3D_TRANSFORM','USE_CREATION');
