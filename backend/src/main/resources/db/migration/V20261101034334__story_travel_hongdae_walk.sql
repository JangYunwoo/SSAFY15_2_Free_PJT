-- story_travel_hongdae_walk
-- docs/1101todo리스트.md #5 #6: 1장은 걸어서 홍대 → 홍대 둘러보기 → 레미, 지하철은 2장 보리에게 갈 때 처음 탄다.
-- 레미를 만난 뒤의 시청 → 홍대 2호선(SUBWAY_RIDE) 단계는 없어졌다. 그 단계에 머문 진행자는 이미 레미를 만났으므로
-- 첫 장소 발견 단계로 옮긴다 (StoryProgressionService.reconcile 이 발견을 확인해 1장을 마무리한다 · 같은 이전을 하므로 배포 순서와 무관).
-- 이미 2장 배달(TRY_DELIVERY) 이후에 있는 진행자는 새 첫 단계(RIDE_TO_BORI)를 거치지 않는다. 완료 기록 · 보상은 건드리지 않는다.

UPDATE main_story_progress
   SET current_step='DISCOVER_FIRST_PLACE', consecutive_failures=0, assist_level=0, updated_at=now()
 WHERE current_chapter=1 AND current_step IN ('SUBWAY_RIDE','FIRST_DOODLE');
