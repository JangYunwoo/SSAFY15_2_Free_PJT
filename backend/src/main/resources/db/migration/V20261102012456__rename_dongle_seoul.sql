-- rename_dongle_seoul
-- 게임 이름 '동글스울' → '동글서울'. 코드 문구는 같은 MR 에서 바꿨고, 여기서는 이미 DB 에 들어간 화면 문구만 고친다
-- (V20261028080415__rename_bell_to_nyang 이 '서울섬' → '동글스울' 로 바꿔 넣은 줄 포함).
-- 두 이름은 글자 수가 같고 끝 받침(ㄹ)도 같아서 조사 · 글자 수 제한은 그대로다.

DO $$
DECLARE
    target  RECORD;
    kind    TEXT;
BEGIN
    FOR target IN SELECT * FROM (VALUES
        ('worlds', 'name'),
        ('item_definitions', 'name'),
        ('npc_definitions', 'name'),
        ('quest_definitions', 'title'),
        ('quest_definitions', 'description'),
        ('quest_definitions', 'dialog'),
        ('quest_checkpoints', 'label'),
        ('story_discoverable_places', 'display_name'),
        ('property_parcels', 'description'),
        ('player_mail', 'title'),
        ('player_mail', 'body'),
        ('announcements', 'title'),
        ('announcements', 'body'),
        ('maintenance_windows', 'message')
    ) AS t(tbl, col)
    LOOP
        SELECT data_type INTO kind
        FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = target.tbl AND column_name = target.col;
        IF NOT FOUND THEN
            CONTINUE;
        END IF;

        EXECUTE format(
            'UPDATE %I SET %I = replace(%I::text, %L, %L)::%s WHERE %I::text LIKE %L',
            target.tbl, target.col, target.col, '동글스울', '동글서울',
            CASE WHEN kind = 'jsonb' THEN 'jsonb' ELSE 'text' END,
            target.col, '%동글스울%');
    END LOOP;
END $$;
