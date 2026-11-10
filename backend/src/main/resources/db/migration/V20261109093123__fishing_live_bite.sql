-- fishing_live_bite
-- 낚시 실시간 입질 (매크로 방어 2단계): 던질 때 입질 시각을 화면에 알려 주지 않고, 그 순간 서버가 실시간으로 알린다.
-- 가짜 입질(nibble)도 서버가 정한다. 진짜 입질 전에 당기면(hook) 물고기가 달아난 것으로 서버에 남는다.

ALTER TABLE sea_fish_catches ADD COLUMN live_bite BOOLEAN NOT NULL DEFAULT FALSE;
-- 가짜 입질 시각 (던진 뒤 ms, 오름차순). 실시간 신호를 놓쳤을 때 확인 요청(signal)이 지난 것만 알려 준다.
ALTER TABLE sea_fish_catches ADD COLUMN nibble_ms INTEGER[];
-- 처음 당긴 시각 (서버 시계) · 진짜 입질 → 처음 당기기 간격 (서버가 잰 반응 시간, 의심 신호 계산용)
ALTER TABLE sea_fish_catches ADD COLUMN hooked_at TIMESTAMPTZ;
ALTER TABLE sea_fish_catches ADD COLUMN hook_delay_ms INTEGER;
-- 너무 일찍(가짜 입질 · 입질 전) 또는 너무 늦게 당겨 달아난 시각 · 이유 (EARLY · LATE). 달아난 던지기는 끌어올릴 수 없다.
ALTER TABLE sea_fish_catches ADD COLUMN spooked_at TIMESTAMPTZ;
ALTER TABLE sea_fish_catches ADD COLUMN spook_reason VARCHAR(8) CHECK (spook_reason IN ('EARLY','LATE'));
