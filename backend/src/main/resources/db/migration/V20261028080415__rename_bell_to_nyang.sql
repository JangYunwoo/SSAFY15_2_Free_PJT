-- rename_bell_to_nyang
-- 게임 이름 '두근두근 서울섬' / '서울섬' → '동글스울', 화폐 '벨' → '냥' (동물의 숲과 겹치지 않게).
-- 코드 문구는 같은 MR 에서 바꿨고, 여기서는 이미 DB 에 들어간 화면 문구만 고친다.
-- 레벨 · 라벨 · 벨트는 화폐가 아니므로 건드리지 않는다. 받침이 바뀌므로 '벨로' → '냥으로', '서울섬으로' → '동글스울로'.
-- 글자 수 제한(VARCHAR)을 넘게 되는 줄은 그대로 둔다.

UPDATE worlds SET name = '동글스울' WHERE code = 'seoul-island' AND name = '두근두근 서울섬';

DO $$
DECLARE
    target  RECORD;
    col     RECORD;
    expr    TEXT;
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
        SELECT data_type, character_maximum_length INTO col
        FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = target.tbl AND column_name = target.col;
        IF NOT FOUND THEN
            CONTINUE;
        END IF;

        expr := format(
            $f$regexp_replace(regexp_replace(replace(replace(%I::text, '서울섬으로', '동글스울로'), '서울섬', '동글스울'),
                '(?<![레라])벨로', '냥으로', 'g'), '(?<![레라])벨(?!트)', '냥', 'g')$f$, target.col);

        EXECUTE format(
            'UPDATE %I SET %I = (%s)::%s WHERE %I::text ~ %L %s',
            target.tbl, target.col, expr,
            CASE WHEN col.data_type = 'jsonb' THEN 'jsonb' ELSE 'text' END,
            target.col, '서울섬|(?<![레라])벨(?!트)',
            CASE WHEN col.character_maximum_length IS NOT NULL
                 THEN format('AND length(%s) <= %s', expr, col.character_maximum_length) ELSE '' END);
    END LOOP;
END $$;
