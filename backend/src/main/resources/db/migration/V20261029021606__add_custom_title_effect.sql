-- 관리자 지정 칭호에 선택형 시각 효과를 저장한다.
ALTER TABLE player_custom_titles
    ADD COLUMN effect varchar(8) NOT NULL DEFAULT 'NONE'
        CHECK (effect IN ('NONE', 'SHINE'));
