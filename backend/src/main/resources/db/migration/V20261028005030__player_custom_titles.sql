-- 관리자 지정 칭호. 한 플레이어에게 현재 칭호 하나만 둔다.
CREATE TABLE player_custom_titles (
    player_id  uuid PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    title_text varchar(20) NOT NULL CHECK (char_length(btrim(title_text)) BETWEEN 1 AND 20),
    color      varchar(7) NOT NULL CHECK (color ~ '^#[0-9A-Fa-f]{6}$'),
    color_target varchar(8) NOT NULL DEFAULT 'TITLE' CHECK (color_target IN ('TITLE', 'NAME')),
    granted_by uuid REFERENCES players(id) ON DELETE SET NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE player_custom_titles IS '관리자가 지정한 이름표 칭호. 레이싱·개발 칭호보다 우선 표시';
