package com.ssafy.seoulisland.story;

import java.util.List;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * 5막 최종 자격 · 피날레 설정 (2번작업 8단계). 목표 값은 여기 한 곳에서만 정한다 (운영 데이터를 보고 환경 변수로 조정).
 * 순자산 · 사업 순이익은 금액 목표 없이 기록(스냅샷)으로만 남긴다 — 최종 조건은 '모든 게임 최고 숙련'이다.
 *
 * @param act5Enabled 4막 → 5막 신규 진입 (끄면 4막 목표를 채워도 4막에 머문다 · 이미 5막인 계정은 그대로)
 * @param enabled 본편 완료 확정 (끄면 자격 판정은 보이지만 완료 · 보상 · 엔딩은 막힌다)
 * @param masteryGames 최고 숙련을 요구하는 게임 id (GameCatalog). 비우면 레이싱(kart)을 뺀 모든 게임 — 레이싱은 따로 판정한다
 * @param masteryLevel 레이싱 · 게임마다 요구하는 숙련 레벨 (기본 15 · 최고 50)
 * @param activeDays 서로 다른 활동일 수 (한국시간)
 * @param rewardCoins 본편 완료 보상 (한 번만)
 */
@ConfigurationProperties("app.story.finale")
public record FinaleProperties(
        @DefaultValue("true") boolean act5Enabled,
        @DefaultValue("true") boolean enabled,
        @DefaultValue({}) List<String> masteryGames,
        @DefaultValue("15") int masteryLevel,
        @DefaultValue("14") int activeDays,
        @DefaultValue("5000") long rewardCoins) {
}
