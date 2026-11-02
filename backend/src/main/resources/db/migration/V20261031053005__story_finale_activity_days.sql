-- story_finale_activity_days
-- 2번작업 8단계: 5막 '서울의 부자가 되다' 최종 자격과 피날레 엔딩.
--  * player_activity_days: 서버가 검증한 플레이(수입 원장 · 레이스 · 배틀 · 미니게임 · 거래)가 있었던 한국시간 날짜.
--    5막 "서로 다른 활동일 14일" 판정에 쓴다. 기존 원장으로 소급 채우고, 이후에는 수입 기록 · 판정 때마다 채운다.
--  * main_story_finale: 본편 완료를 한 번만 확정한 기록. 보상(main_story_reward_claims 'FINALE_ENDING')과 같은 거래에서 만든다.
--    개인 기록 스냅샷(snapshot)은 완료 순간에 얼려 두고 엔딩 자막은 이 값만 쓴다 (가짜 · 빈 값 없음).
--    ending_status 는 영상 확인 상태일 뿐이고 완료 · 보상과 무관하다 (건너뛰기 · 로딩 실패도 완료 유지).

CREATE TABLE player_activity_days (
    player_id    UUID        NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    activity_day DATE        NOT NULL,
    first_source VARCHAR(32) NOT NULL,
    recorded_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, activity_day)
);

INSERT INTO player_activity_days(player_id, activity_day, first_source)
SELECT player_id, d, min(src) FROM (
    SELECT player_id, (created_at AT TIME ZONE 'Asia/Seoul')::date AS d, 'INCOME' AS src FROM income_events
    UNION ALL
    SELECT player_id, (created_at AT TIME ZONE 'Asia/Seoul')::date, 'RACING' FROM racing_results WHERE NOT dnf
    UNION ALL
    SELECT r.player_id, (m.finished_at AT TIME ZONE 'Asia/Seoul')::date, 'BATTLE'
      FROM battle_results r JOIN battle_matches m ON m.id = r.match_id
     WHERE m.status = 'finished' AND m.finished_at IS NOT NULL AND NOT r.left_match
    UNION ALL
    SELECT player_id, (submitted_at AT TIME ZONE 'Asia/Seoul')::date, 'MINIGAME' FROM minigame_runs
     WHERE status = 'ACCEPTED' AND submitted_at IS NOT NULL
    UNION ALL
    SELECT player_id, (created_at AT TIME ZONE 'Asia/Seoul')::date, 'COIN' FROM coin_transactions
     WHERE reason_type IN ('QUEST_REWARD','GAME_REWARD','FISH_SALE','FARM_CROP_SELL','MARKET_SELL','PROPERTY_INCOME','BUSINESS_SETTLEMENT')
) x
GROUP BY player_id, d
ON CONFLICT DO NOTHING;

CREATE TABLE main_story_finale (
    player_id             UUID        PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    completed_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    reward_coins          BIGINT      NOT NULL,
    snapshot              JSONB       NOT NULL,
    ending_status         VARCHAR(12) NOT NULL DEFAULT 'PENDING',
    ending_viewed_at      TIMESTAMPTZ,
    view_count            INTEGER     NOT NULL DEFAULT 0,
    business_operation_id UUID        NOT NULL REFERENCES business_operations(id),
    CONSTRAINT ck_main_story_finale_ending CHECK (ending_status IN ('PENDING', 'WATCHED', 'SKIPPED', 'FALLBACK')),
    CONSTRAINT ck_main_story_finale_reward CHECK (reward_coins >= 0)
);
