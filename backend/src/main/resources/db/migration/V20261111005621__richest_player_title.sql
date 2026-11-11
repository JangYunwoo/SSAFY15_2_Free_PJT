-- richest_player_title
-- "동글서울 1등부자": 실제 유저(REAL_USER · ACTIVE) 중 보유 냥 1등에게 자동으로 붙는 칭호. 한 행만 둔다.
-- RichestTitleService 가 주기적으로 1등을 다시 계산해 player_id 를 옮긴다. 관리자 지정 칭호보다 먼저 보인다.
CREATE TABLE richest_title (
    id           smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    player_id    uuid REFERENCES players(id) ON DELETE SET NULL,
    title_text   varchar(20) NOT NULL CHECK (char_length(btrim(title_text)) BETWEEN 1 AND 20),
    color        varchar(7) NOT NULL CHECK (color ~ '^#[0-9A-Fa-f]{6}$'),
    color_target varchar(8) NOT NULL DEFAULT 'TITLE' CHECK (color_target IN ('TITLE', 'NAME')),
    effect       varchar(8) NOT NULL DEFAULT 'SHINE' CHECK (effect IN ('NONE', 'SHINE')),
    updated_at   timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE richest_title IS '보유 냥 1등 자동 칭호 (한 행). player_id 는 RichestTitleService 가 옮긴다';

INSERT INTO richest_title(id, title_text, color, color_target, effect) VALUES (1, '동글서울 1등부자', '#C9A227', 'TITLE', 'SHINE');

-- 관리자가 손으로 준 같은 칭호의 색 · 효과를 그대로 이어받고, 손으로 준 칭호는 지운다 (1등부자가 둘이 되지 않게).
UPDATE richest_title r
   SET title_text = c.title_text, color = upper(c.color), color_target = c.color_target, effect = c.effect
  FROM (SELECT btrim(title_text) AS title_text, color, color_target, effect
          FROM player_custom_titles
         WHERE replace(title_text, ' ', '') = '동글서울1등부자'
         ORDER BY updated_at DESC LIMIT 1) c
 WHERE r.id = 1;

DELETE FROM player_custom_titles WHERE replace(title_text, ' ', '') = '동글서울1등부자';

-- 운영 테스트용으로 쓰던 두 계정은 실제 유저 순위에서 뺀다 (2026-11-11 사용자 확인).
UPDATE accounts a
   SET account_type = 'TEST_ACCOUNT'
  FROM players p
 WHERE p.account_id = a.id AND p.nickname IN ('테스트', '쫑빈') AND a.account_type = 'REAL_USER';
