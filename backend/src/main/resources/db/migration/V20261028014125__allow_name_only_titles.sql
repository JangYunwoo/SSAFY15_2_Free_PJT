-- allow_name_only_titles
-- 칭호 문구 없이 이름 색상만 꾸미는 관리자 설정을 허용한다.
ALTER TABLE player_custom_titles
    DROP CONSTRAINT IF EXISTS player_custom_titles_title_text_check;

ALTER TABLE player_custom_titles
    ADD CONSTRAINT player_custom_titles_title_text_check
    CHECK (char_length(btrim(title_text)) BETWEEN 0 AND 20);
