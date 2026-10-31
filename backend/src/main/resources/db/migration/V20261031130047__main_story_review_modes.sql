-- main_story_review_modes
-- 2번작업 추가 1장: 스토리 검토 모드. 관리자가 관리자 · QA(베타 테스터) 계정에 켜 두면
-- 그 계정은 게임 안에서 메인 스토리 단계를 앞 · 뒤로 넘길 수 있다 (보상 없음 · 감사 로그 MAIN_STORY_REVIEW_STEP).
-- 끈 계정도 줄은 남긴다 (켠 · 끈 관리자 · 시각 · 사유). 한 번이라도 켠 계정은 스토리 퍼널 통계에서 뺀다.
CREATE TABLE main_story_review_modes (
    player_id   UUID         PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    enabled     BOOLEAN      NOT NULL,
    enabled_by  UUID         REFERENCES players(id),
    enabled_at  TIMESTAMPTZ,
    reason      VARCHAR(500) NOT NULL,
    updated_by  UUID         NOT NULL REFERENCES players(id),
    updated_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT ck_main_story_review_reason CHECK (length(trim(reason)) > 0)
);
