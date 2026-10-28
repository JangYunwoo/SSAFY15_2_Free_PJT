-- player_titles
-- 게임 칭호 (메인스토리.MD "게임별 경험치·랭킹·칭호 설계").
--   PERMANENT: 숙련 레벨 10 · 25 · 50 에서 받는 게임별 영구 칭호 (code = game:<게임 id>:<레벨>). 시즌이 끝나도 지우지 않는다.
--   SEASON   : 시즌 상위 10% · 1위 칭호 (season 에 시즌 번호, 다음 단계 GameSeasonService 가 넣는다).
--   label 은 받은 순간의 문구를 그대로 둔다 (나중에 문구 표를 바꿔도 이미 받은 칭호는 그대로).
--   color 는 이름표 칭호 색 (null = 기본색). 시즌 1위 금색 챔피언 칭호 등에 쓴다.
CREATE TABLE player_titles (
    player_id   uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    code        varchar(80) NOT NULL,
    game_id     varchar(40),
    kind        varchar(10) NOT NULL CHECK (kind IN ('PERMANENT', 'SEASON')),
    season      integer,
    label       varchar(40) NOT NULL CHECK (char_length(btrim(label)) BETWEEN 1 AND 40),
    color       varchar(7) CHECK (color ~ '^#[0-9A-Fa-f]{6}$'),
    granted_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, code),
    CHECK ((kind = 'SEASON') = (season IS NOT NULL))
);

-- 닉네임 아래 보일 대표 칭호 하나 (주민이 고름). 없으면 예전처럼 레이싱 칭호가 보인다.
--   관리자 칭호(player_custom_titles) > 대표 칭호 > 레이싱 칭호.
CREATE TABLE player_representative_title (
    player_id   uuid PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    code        varchar(80) NOT NULL,
    updated_at  timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (player_id, code) REFERENCES player_titles(player_id, code) ON DELETE CASCADE
);
