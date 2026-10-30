-- content_taste_uses
-- 메인 스토리 v2 S7 (docs/designs/main-story-v2.md 0-7 R7 · 0-8 F8): 아직 안 열린 B · A급 콘텐츠의 하루 1판 "맛보기".
-- 맛보기 판은 보상 · 랭킹 · 시즌 · 경험치 없이 체험만 한다. 하루 경계는 게임 보상 하루 한도와 같은 한국시간 오전 5시.
-- 같은 사람 · 같은 콘텐츠 · 같은 날은 한 줄만 (PK 가 동시 요청도 하나만 통과시킨다).
CREATE TABLE content_taste_uses (
    player_id    uuid        NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    content_key  varchar(40) NOT NULL,
    taste_day    date        NOT NULL,
    -- 섬 미니게임 맛보기 판의 티켓 (minigame_runs.id). 결과를 낼 때 이 판이 맛보기인지 여기서 찾는다.
    run_id       uuid,
    used_at      timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, content_key, taste_day)
);
CREATE UNIQUE INDEX uq_content_taste_uses_run ON content_taste_uses(run_id) WHERE run_id IS NOT NULL;

-- 맛보기 판 결과는 TASTE: 랭킹(ACCEPTED · LEGACY) · 시즌(ACCEPTED) · 경험치 · 스토리 판정(ACCEPTED)에 잡히지 않는다.
ALTER TABLE minigame_runs DROP CONSTRAINT ck_minigame_runs_status;
ALTER TABLE minigame_runs ADD CONSTRAINT ck_minigame_runs_status
    CHECK (status IN ('OPEN', 'ACCEPTED', 'REJECTED', 'ABANDONED', 'LEGACY', 'TASTE'));
