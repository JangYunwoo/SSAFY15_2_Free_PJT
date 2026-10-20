-- ============================================================================
--  V11 회원 게임 저장 데이터를 서버로
--
--  지금까지 프론트가 브라우저 localStorage 에 들고 있던 회원 저장을 DB 로 옮긴다.
--   - player_profiles : 꾸미기(look) · 최고 기록 · 도감 · 집 배치 · 설정
--                       (마지막 위치는 이미 players.last_position 에 있다)
--
--  JSON 칸은 서버가 모양을 정의하지 않는다. 게임 클라이언트가 쓰는 모양을 그대로 보관한다.
-- ============================================================================

-- 플레이어 저장 데이터 (1인 1행, 처음 저장할 때 만든다)
CREATE TABLE player_profiles (
    player_id   UUID PRIMARY KEY REFERENCES players (id) ON DELETE CASCADE,
    look        JSONB,
    best_scores JSONB       NOT NULL DEFAULT '{}',
    dex         JSONB       NOT NULL DEFAULT '{}',
    house       JSONB       NOT NULL DEFAULT '[]',
    settings    JSONB       NOT NULL DEFAULT '{}',
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
