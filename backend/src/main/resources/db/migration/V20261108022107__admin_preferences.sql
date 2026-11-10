-- admin_preferences
-- 관리자 개인 화면 설정 (작업지시 6번 내비게이션 개인화): 사이드바 접기 · 좌우 · 너비 · 묶음/항목 순서 · 고정 항목.
-- 관리자 한 명당 한 줄. 내용은 화면이 정한 JSON (서버는 알려진 칸 · 모양만 검사한다). 초기화 = 줄 삭제.
CREATE TABLE admin_preferences (
    admin_player_id UUID        PRIMARY KEY REFERENCES players (id) ON DELETE CASCADE,
    prefs           JSONB       NOT NULL DEFAULT '{}'::jsonb,
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_admin_preferences_object CHECK (jsonb_typeof(prefs) = 'object'),
    CONSTRAINT ck_admin_preferences_size CHECK (octet_length(prefs::text) <= 16384)
);
