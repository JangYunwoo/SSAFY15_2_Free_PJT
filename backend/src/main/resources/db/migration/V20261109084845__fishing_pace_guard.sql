-- fishing_pace_guard
-- 낚시 매크로 방어: 던지기 1회용 challenge · 끌어올리기 입력 기록 · 플레이어별 속도 상태 · 경고/쉬어가기 기록.
-- 의심 신호는 기록과 일시적 낚시 쉬어가기에만 쓴다 (계정 정지 · 아이템 삭제 · 재화 회수 없음).

-- 던질 때 서버가 발급한 1회용 challenge 의 SHA-256 (원문은 저장하지 않는다). 예전 행은 NULL = challenge 없이 끌어올림.
ALTER TABLE sea_fish_catches ADD COLUMN challenge_hash BYTEA;
-- 끌어올리기 때 화면이 보낸 연타 값(자기신고)과 서버가 잰 입질 → 끌어올리기 간격(ms). 의심 신호 계산에만 쓴다.
ALTER TABLE sea_fish_catches ADD COLUMN hook_presses SMALLINT;
ALTER TABLE sea_fish_catches ADD COLUMN hook_ms INTEGER;
ALTER TABLE sea_fish_catches ADD COLUMN claim_delay_ms INTEGER;

-- 플레이어별 현재 단계 (한 줄). cooldown_until 이 지나면 저절로 풀린다.
CREATE TABLE fishing_pace_state (
    player_id UUID PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    warned_at TIMESTAMPTZ,
    warn_reasons TEXT,
    cooldown_until TIMESTAMPTZ,
    cooldown_reasons TEXT,
    cooldown_count INTEGER NOT NULL DEFAULT 0,
    last_cooldown_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 경고 · 쉬어가기 · (쉬는 중) 던지기 거절 기록. 관리자 관측용. 토큰 · IP · 개인정보는 넣지 않는다.
CREATE TABLE fishing_pace_events (
    id BIGSERIAL PRIMARY KEY,
    player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    kind VARCHAR(16) NOT NULL CHECK (kind IN ('WARN','COOLDOWN','BLOCKED')),
    reasons TEXT NOT NULL,
    metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
    cooldown_until TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_fishing_pace_events_created ON fishing_pace_events(created_at DESC);
CREATE INDEX ix_fishing_pace_events_player ON fishing_pace_events(player_id,created_at DESC);
