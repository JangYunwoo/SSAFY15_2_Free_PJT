-- agent_sea_fishing_spots
-- 기존 바다 물가 2곳의 6자리를 상주 낚시 인원 전용으로 분리한다.
-- 일반 fishing 예약은 한강 자리를, sea_fishing 예약은 아래 바다 자리만 받는다.
UPDATE activity_spots
SET activity = 'sea_fishing'
WHERE id IN ('fish_0_0', 'fish_0_1', 'fish_0_2', 'fish_1_0', 'fish_1_1', 'fish_1_2');
