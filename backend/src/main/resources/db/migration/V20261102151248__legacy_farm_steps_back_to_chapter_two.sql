-- legacy_farm_steps_back_to_chapter_two
-- 2026-10-29 0db3cfc3 배포 동안 '첫 수확 · 농부의마켓 판매'가 3장(첫 자동차) 맨 앞이었다. 10-30 c4661744 에서 2장으로 돌렸지만
-- 그 사이 농사를 마친 진행자는 3장 FARM_HARVEST · SELL_AT_BOOTH 에 남아, 미션 카드 제목(수확)과 머리말 · 칸(첫 자동차)이 어긋났다.
-- 이 진행자를 2장 같은 단계로 되돌린다. 2장 보상(두 번째 보물 · 1막 보상)은 이미 받았고 코드로 한 번만 주므로 다시 나가지 않는다.
-- 2장 완료 확인 기록(main_story_completion_acknowledgements)도 그대로라 '2단계 완료' 창이 다시 뜨지 않는다.

-- 1) 판매 단계에 있던 진행자가 3장으로 남긴 수확 완료 기록을 2장으로
UPDATE main_story_step_completions c
   SET chapter=2
  FROM main_story_progress p
 WHERE c.player_id=p.player_id AND c.story_version=p.story_version
   AND p.current_chapter=3 AND p.current_step IN ('FARM_HARVEST','SELL_AT_BOOTH')
   AND c.chapter=3 AND c.step_code IN ('FARM_HARVEST','SELL_AT_BOOTH');

-- 2) 진행 위치를 2장으로 (단계는 그대로 · max_reached_chapter 는 통계용이라 그대로)
UPDATE main_story_progress
   SET current_chapter=2, updated_at=now()
 WHERE current_chapter=3 AND current_step IN ('FARM_HARVEST','SELL_AT_BOOTH');
