package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.time.Instant;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 장소 레지스트리 · 인구밀도 · 사람 먼저 (터미널 3) — DB 없는 순수 규칙 */
class AgentPlacesTest {

    private static AgentPlaces.Place casino() {
        return AgentPlaces.placeOf("shop:casino");
    }

    @Test
    @DisplayName("빈 영업 장소에는 권장 인원만큼, 사람이 몰리면 에이전트 몫이 줄고 사람 몫은 늘 남긴다")
    void 사람먼저() {
        AgentPlaces.Place c = casino(); // 수용 16 · 권장 4 · 사람 몫 4
        assertThat(AgentPlaces.desiredAgents(c, 0, 20)).isEqualTo(6);   // 저녁 1.5배
        assertThat(AgentPlaces.desiredAgents(c, 2, 20)).isEqualTo(4);   // 사람이 있으면 0.7배
        assertThat(AgentPlaces.desiredAgents(c, 6, 20)).isEqualTo(2);   // 사람이 권장 이상이면 0.3배
        assertThat(AgentPlaces.desiredAgents(c, 16, 20)).isZero();      // 사람으로 꽉 참
        assertThat(AgentPlaces.desiredAgents(c, 14, 20)).isLessThanOrEqualTo(2);
        // 사람 몫: 사람이 없어도 capacity − humanReserve 를 넘지 않는다
        AgentPlaces.Place shop = AgentPlaces.placeOf("shop:furniture"); // 수용 4 · 사람 몫 1
        assertThat(AgentPlaces.desiredAgents(shop, 0, 14)).isBetween(1, 3);
    }

    @Test
    @DisplayName("새벽에는 최소 노출 인원도 0, 낮에는 주요 장소에 최소 1명")
    void 시간대() {
        AgentPlaces.Place karaoke = AgentPlaces.placeOf("mini:karaoke");
        assertThat(AgentPlaces.desiredAgents(karaoke, 0, 3)).isEqualTo(0);
        assertThat(AgentPlaces.desiredAgents(karaoke, 0, 16)).isGreaterThanOrEqualTo(1);
        assertThat(AgentPlaces.timeFactor("casino", 21)).isGreaterThan(AgentPlaces.timeFactor("casino", 9));
        assertThat(AgentPlaces.timeFactor("shop", 2)).isLessThan(AgentPlaces.timeFactor("shop", 14));
    }

    @Test
    @DisplayName("상태: 꽉 참 · 많음 · 모자람 · 알맞음")
    void 상태() {
        AgentPlaces.Place c = casino();
        assertThat(AgentPlaces.status(c, 10, 6, 2)).isEqualTo("FULL");
        assertThat(AgentPlaces.status(c, 1, 5, 2)).isEqualTo("OVER");
        assertThat(AgentPlaces.status(c, 0, 0, 3)).isEqualTo("UNDER");
        assertThat(AgentPlaces.status(c, 0, 3, 3)).isEqualTo("OK");
    }

    @Test
    @DisplayName("등록 안 된 장소도 종류를 붙인다: 집 · 미니게임 · 가게 · 기타")
    void 종류() {
        assertThat(AgentPlaces.placeOf("space:11111111-2222-3333-4444-555555555555").type()).isEqualTo("home");
        assertThat(AgentPlaces.placeOf("mini:newgame").type()).isEqualTo("minigame");
        assertThat(AgentPlaces.placeOf("shop:bank").type()).isEqualTo("shop");
        assertThat(AgentPlaces.placeOf("boat").type()).isEqualTo("other");
        assertThat(AgentPlaces.placeOf(null)).isNull();
        assertThat(AgentPlaces.REGISTRY).extracting(AgentPlaces.Place::placeId).doesNotHaveDuplicates()
                .contains("shop:casino", "shop:furniture", "mini:karaoke", "world");
    }

    @Test
    @DisplayName("상태 보고: 장소가 바뀌면 20초 안이어도 남긴다 (짧은 실내 체류가 표본에서 빠지지 않게)")
    void 장소바뀜() {
        assertThat(AgentEvaluation.placeChanged("world", "shop:casino")).isTrue();
        assertThat(AgentEvaluation.placeChanged("shop:casino", "shop:casino")).isFalse();
        assertThat(AgentEvaluation.placeChanged(null, "world")).isTrue();
        assertThat(AgentEvaluation.placeChanged("world", null)).isFalse();
        assertThat(AgentEvaluation.placeChanged("world", " ")).isFalse();
    }

    @Test
    @DisplayName("자리 장소 → 섬 장소: 실내만 그대로, 물가 · 명소 자리는 바깥(world)")
    void 섬장소() {
        assertThat(AgentSocialPlans.islandPlace("shop:casino")).isEqualTo("shop:casino");
        assertThat(AgentSocialPlans.islandPlace("mini:karaoke")).isEqualTo("mini:karaoke");
        assertThat(AgentSocialPlans.islandPlace("water")).isEqualTo("world");
        assertThat(AgentSocialPlans.islandPlace(null)).isEqualTo("world");
    }

    @Test
    @DisplayName("제작 차 구매 정책: 에이전트 매물 · 새 매물 · 고가 · 예산 · 하루 한 대 · 판매자 몰아주기를 막고 정상 매물은 통과")
    void 차구매정책() {
        Instant now = Instant.parse("2026-11-07T12:00:00Z");
        Duration first = Duration.ofMinutes(30);
        Instant old = now.minus(Duration.ofHours(2));
        AgentMarketGuard.Facts ok = new AgentMarketGuard.Facts(false, 5000, old, 20000, 0, 0);
        assertThat(AgentMarketGuard.decide(ok, now, 20000, first)).isNull();
        assertThat(AgentMarketGuard.decide(new AgentMarketGuard.Facts(true, 5000, old, 20000, 0, 0), now, 20000, first)).contains("에이전트가 올린");
        assertThat(AgentMarketGuard.decide(new AgentMarketGuard.Facts(false, 5000, now.minus(Duration.ofMinutes(5)), 20000, 0, 0), now, 20000, first))
                .contains("사람이 먼저");
        assertThat(AgentMarketGuard.decide(new AgentMarketGuard.Facts(false, 25000, old, 900000, 0, 0), now, 20000, first)).contains("상한");
        assertThat(AgentMarketGuard.decide(new AgentMarketGuard.Facts(false, 5000, old, 9999, 0, 0), now, 20000, first)).contains("절반");
        assertThat(AgentMarketGuard.decide(new AgentMarketGuard.Facts(false, 5000, old, 20000, 1, 0), now, 20000, first)).contains("하루");
        assertThat(AgentMarketGuard.decide(new AgentMarketGuard.Facts(false, 5000, old, 20000, 0, 3), now, 20000, first)).contains("판매자");
        assertThat(AgentMarketGuard.VEHICLE_PURCHASE.matcher("/api/v1/market/vehicle-listings/11111111-2222-3333-4444-555555555555/purchase").matches()).isTrue();
        assertThat(AgentMarketGuard.VEHICLE_PURCHASE.matcher("/api/v1/market/vehicle-listings").matches()).isFalse();
        assertThat(AgentMarketGuard.VEHICLE_PURCHASE.matcher("/api/v1/market/listings/11111111-2222-3333-4444-555555555555/purchase").matches()).isFalse();
    }
}
