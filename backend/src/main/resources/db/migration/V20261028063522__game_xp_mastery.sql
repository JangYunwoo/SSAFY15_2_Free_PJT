-- 게임별 영구 경험치 · 숙련 레벨 (메인스토리.MD "게임별 경험치·랭킹·칭호 설계").
--   서버가 검증한 판(미니게임 티켓 ACCEPTED · 서바이벌 정산 · 오리배 방 정산 · 레이싱 결과)만 쌓는다.
--   레벨 · 표시 등급(브론즈 → 다이아)은 xp 에서 계산한다 (GameXpService) — 저장하지 않는다.
--   시즌이 끝나도 초기화하지 않는다 (시즌 랭킹은 따로).
CREATE TABLE player_game_xp (
    player_id   uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    game_id     varchar(40) NOT NULL,
    xp          integer NOT NULL DEFAULT 0 CHECK (xp >= 0),
    plays       integer NOT NULL DEFAULT 0 CHECK (plays >= 0),
    wins        integer NOT NULL DEFAULT 0 CHECK (wins >= 0),
    best_score  integer,
    updated_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, game_id)
);

-- 판마다 한 줄 (같은 판 재전송 · 재정산은 UNIQUE 로 두 번 주지 않음). xp 0 인 줄도 남긴다 (reason = 깎인 이유).
--   outcome: WIN · COMPLETE · LOSS — 짧은 시간 연속 패배를 세는 데 쓴다.
CREATE TABLE game_xp_grants (
    id           uuid PRIMARY KEY,
    source_type  varchar(30) NOT NULL,
    source_id    varchar(100) NOT NULL,
    player_id    uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    game_id      varchar(40) NOT NULL,
    xp           integer NOT NULL CHECK (xp >= 0),
    outcome      varchar(10) NOT NULL CHECK (outcome IN ('WIN', 'COMPLETE', 'LOSS')),
    reason       varchar(30),
    created_at   timestamptz NOT NULL DEFAULT now(),
    UNIQUE (source_type, source_id, player_id)
);
CREATE INDEX idx_game_xp_grants_player_game ON game_xp_grants (player_id, game_id, created_at DESC);
