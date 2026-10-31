-- story_combat_coop_casino_ledgers (2번작업 6단계: 전투 · 협동 · 카지노를 3막 콘텐츠 여권에 연결)
--
-- 1) 배틀로얄 결과에 잠수 판단 근거를 남긴다.
--    left_match = 경기 중에 나감, engaged = 총을 줍거나 쏘거나 피해를 줌 (서버 BattleTelemetry 기준).
--    이 열이 생기기 전의 결과는 NULL — 여권 · 최종 판정은 그때만 예전 규칙(60초 이상 생존)으로 본다.
ALTER TABLE battle_results ADD COLUMN left_match BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE battle_results ADD COLUMN engaged BOOLEAN;

-- 2) 혼자 들어온 사람의 배틀로얄: 봇 연습 경기(서버가 판정하는 7봇 경기)의 사람 결과.
--    경험치 · 시즌 점수 · 냥은 주지 않는다. 스토리 여권과 5막 배틀로얄 경기 수 판정에만 쓴다.
CREATE TABLE battle_practice_results (
    match_id     UUID             NOT NULL,
    player_id    UUID             NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    difficulty   VARCHAR(16)      NOT NULL,
    placement    INTEGER          NOT NULL CHECK (placement BETWEEN 1 AND 8),
    participants INTEGER          NOT NULL CHECK (participants BETWEEN 1 AND 8),
    kills        INTEGER          NOT NULL,
    damage       BIGINT           NOT NULL,
    survived     DOUBLE PRECISION NOT NULL,
    engaged      BOOLEAN          NOT NULL,
    left_match   BOOLEAN          NOT NULL,
    finished_at  TIMESTAMPTZ      NOT NULL DEFAULT now(),
    PRIMARY KEY (match_id, player_id)
);
CREATE INDEX ix_battle_practice_results_player ON battle_practice_results(player_id, finished_at);

-- 3) 협동 건설 개인 기여 원장 (지금까지는 보상 지급 작업 COOP_REWARD 로 대신했다).
--    한 판 · 한 사람 한 줄. score = 납품 1 · 조립 2, left_reason = NONE · VOLUNTARY · GRACE.
CREATE TABLE coop_session_results (
    session_id     UUID         NOT NULL,
    player_id      UUID         NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    site_id        VARCHAR(64)  NOT NULL,
    outcome        VARCHAR(16)  NOT NULL,
    score          INTEGER      NOT NULL CHECK (score >= 0),
    left_reason    VARCHAR(16)  NOT NULL,
    amount         INTEGER      NOT NULL CHECK (amount >= 0),
    played_seconds DOUBLE PRECISION,
    created_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    PRIMARY KEY (session_id, player_id)
);
CREATE INDEX ix_coop_session_results_player ON coop_session_results(player_id, created_at);

-- 4) 여권 칸 설명을 새 판정에 맞춘다.
UPDATE content_passport_items
   SET objective = '배틀로얄을 잠수 없이 끝까지 마치기 (혼자면 봇 연습 경기 보통 이상도 인정)',
       evidence_source = 'battle_results|battle_practice_results:ENGAGED'
 WHERE code = 'COMBAT_BATTLE';
UPDATE content_passport_items
   SET objective = '협동 건설에 기여하거나 협동 서바이벌을 잠수 없이 끝내기 (혼자 시작 가능)',
       evidence_source = 'coop_session_results|survival_runs:coop'
 WHERE code = 'COOP_ONE';
UPDATE content_passport_items
   SET objective = '슬롯 · 블랙잭 · 룰렛 · 포커 중 한 판 해 보기 (잃어도 인정)',
       evidence_source = 'casino_spins|casino_*_round_players|casino_escrows:poker'
 WHERE code = 'CASINO_TRY';
