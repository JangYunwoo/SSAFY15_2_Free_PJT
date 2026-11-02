-- farm_single_watering
-- 텃밭 물주기를 단계마다 → 심은 뒤 한 번으로 바꾼다 (FarmGrowth). stage_ready_at 의 뜻이
-- "지금 단계가 끝나는 시각" → "다 자라는 시각" 으로 바뀌므로, 이미 심어 둔 칸을 새 뜻으로 옮긴다.
--  - 타이머가 있는 칸: 그 단계가 끝나는 시각 + 뒤 단계 시간의 합 (물을 바로바로 준 것처럼 이어서 자람)
--  - 물을 기다리던 칸(2단계 이상): 지금부터 남은 단계 시간의 합
--  - 아직 첫 물을 안 준 칸(0단계 · 타이머 없음): 그대로 (물 한 번 주면 됨)
-- 단계 시간은 이 시점의 shared/crops.json 값이다 (상추 120/180/240 · 토마토 300/420/600 · 딸기 600/900/1200).
-- 목록에 없는 작물 코드는 건드리지 않는다.

WITH stage_seconds(crop_code, idx, secs) AS (
    VALUES ('LETTUCE', 0, 120), ('LETTUCE', 1, 180), ('LETTUCE', 2, 240),
           ('TOMATO', 0, 300), ('TOMATO', 1, 420), ('TOMATO', 2, 600),
           ('STRAWBERRY', 0, 600), ('STRAWBERRY', 1, 900), ('STRAWBERRY', 2, 1200)
)
UPDATE farm_plots fp
SET stage_ready_at = CASE
        WHEN fp.stage_ready_at IS NOT NULL THEN fp.stage_ready_at + make_interval(secs => (
            SELECT COALESCE(SUM(s.secs), 0) FROM stage_seconds s WHERE s.crop_code = fp.crop_code AND s.idx > fp.stage))
        ELSE now() + make_interval(secs => (
            SELECT COALESCE(SUM(s.secs), 0) FROM stage_seconds s WHERE s.crop_code = fp.crop_code AND s.idx >= fp.stage))
    END,
    updated_at = now()
WHERE fp.crop_code IN (SELECT DISTINCT crop_code FROM stage_seconds)
  AND (fp.stage_ready_at IS NOT NULL OR fp.stage > 0);

-- 비료 50냥 → 20냥 (shared/crops.json). 실제 값은 카탈로그가 정하고 item_definitions.base_price 는 참고용이라 맞춰만 둔다.
UPDATE item_definitions SET base_price = 20 WHERE code = 'FERTILIZER' AND base_price = 50;
