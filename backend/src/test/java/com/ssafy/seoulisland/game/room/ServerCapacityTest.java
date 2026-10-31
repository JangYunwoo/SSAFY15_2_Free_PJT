package com.ssafy.seoulisland.game.room;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;

import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

import com.ssafy.seoulisland.mvp.ApiProblem;

import tools.jackson.databind.json.JsonMapper;

/** 서버(arena · racing) 합계 방 한도 (1번 추가할 일 1) */
class ServerCapacityTest {

    final JsonMapper mapper = JsonMapper.builder().build();

    RoomHub<RoomHubTest.Box> hub(String game, int maxRooms, ServerCapacity capacity) {
        RoomHub<RoomHubTest.Box> h = new RoomHub<>(new RoomHub.Spec(game, 50, maxRooms, Duration.ofSeconds(20), null, true),
                new RoomHubTest.Game(), mapper);
        h.capacity(capacity);
        return h;
    }

    static void open(RoomHub<RoomHubTest.Box> h) {
        RoomHubTest.Box box = new RoomHubTest.Box();
        h.opened(box, UUID.randomUUID());
    }

    @Test
    void 한_게임만_있으면_예전_게임별_한도_40개_그대로() {
        ServerCapacity cap = new ServerCapacity();
        RoomHub<RoomHubTest.Box> soccer = hub("soccer", 40, cap);
        for (int i = 0; i < 40; i++) {
            soccer.requireSlot(() -> new IllegalStateException("SOCCER_BUSY"));
            open(soccer);
        }
        assertThat(cap.used(ServerCapacity.ARENA)).isEqualTo(40 * 54).isLessThanOrEqualTo(2_190);
        // 41번째는 게임별 한도가 먼저 (예전 오류 그대로)
        assertThatThrownBy(() -> soccer.requireSlot(() -> new IllegalStateException("SOCCER_BUSY"))).hasMessage("SOCCER_BUSY");
    }

    @Test
    void 같은_arena_게임끼리_합쳐서_넘치면_새_방을_지금_방이_꽉_찼어요로_막는다() {
        ServerCapacity cap = new ServerCapacity();
        RoomHub<RoomHubTest.Box> soccer = hub("soccer", 40, cap);
        RoomHub<RoomHubTest.Box> survival = hub("survival", 40, cap);
        for (int i = 0; i < 30; i++) open(soccer);
        for (int i = 0; i < 10; i++) open(survival);
        assertThat(cap.used(ServerCapacity.ARENA)).isEqualTo(2_160);
        assertThatThrownBy(() -> survival.requireSlot(() -> new IllegalStateException("SURVIVAL_BUSY")))
                .isInstanceOfSatisfying(ApiProblem.class, e -> {
                    assertThat(e.code()).isEqualTo("SERVER_ROOMS_FULL");
                    assertThat(e.getMessage()).contains("지금 방이 꽉 찼어요");
                });
        // 다른 서버(racing)는 영향 없음
        RoomHub<RoomHubTest.Box> kart = hub("kart", 40, cap);
        kart.requireSlot(() -> new IllegalStateException("KART_BUSY"));
        // 방이 하나 끝나면 다시 열 수 있다 (돌던 방은 그대로 — 막는 건 새 방뿐)
        soccer.rooms.remove(soccer.rooms.keySet().iterator().next());
        survival.requireSlot(() -> new IllegalStateException("SURVIVAL_BUSY"));
    }

    @Test
    void racing_은_카트와_레이싱_합계() {
        ServerCapacity cap = new ServerCapacity(2_190, 540);
        RoomHub<RoomHubTest.Box> kart = hub("kart", 40, cap);
        RoomHub<RoomHubTest.Box> racing = hub("racing", 40, cap);
        for (int i = 0; i < 6; i++) open(kart);
        for (int i = 0; i < 4; i++) open(racing);
        assertThatThrownBy(() -> kart.requireSlot(() -> new IllegalStateException("KART_BUSY")))
                .isInstanceOfSatisfying(ApiProblem.class, e -> assertThat(e.code()).isEqualTo("SERVER_ROOMS_FULL"));
        assertThat(cap.status()).containsOnlyKeys("racing");
        @SuppressWarnings("unchecked")
        Map<String, Object> racingStatus = (Map<String, Object>) cap.status().get("racing");
        assertThat(racingStatus).containsEntry("used", 540).containsEntry("budget", 540)
                .containsEntry("games", Map.of("kart", 324, "racing", 216));
    }

    @Test
    void 예산_0_이하는_서버_한도_끔_그리고_환경_변수로_방_무게를_바꾼다() {
        ServerCapacity off = new ServerCapacity(0, 0);
        RoomHub<RoomHubTest.Box> soccer = hub("soccer", 100, off);
        for (int i = 0; i < 60; i++) open(soccer);
        soccer.requireSlot(() -> new IllegalStateException("SOCCER_BUSY"));

        MockEnvironment env = new MockEnvironment().withProperty("app.capacity.cost.duckboat", "300");
        ServerCapacity tuned = new ServerCapacity(1_000, 1_000, env);
        assertThat(tuned.roomCost("duckboat")).isEqualTo(300);
        assertThat(tuned.roomCost("soccer")).isEqualTo(ServerCapacity.DEFAULT_ROOM_COST);
        RoomHub<RoomHubTest.Box> duck = hub("duckboat", 40, tuned);
        for (int i = 0; i < 3; i++) open(duck);
        assertThatThrownBy(() -> duck.requireSlot(() -> new IllegalStateException("DUCKBOAT_BUSY")))
                .isInstanceOfSatisfying(ApiProblem.class, e -> assertThat(e.code()).isEqualTo("SERVER_ROOMS_FULL"));
    }

    @Test
    void 다른_게임_사용량_배틀로얄_계산용() {
        ServerCapacity cap = new ServerCapacity();
        AtomicInteger battle = new AtomicInteger(400);
        cap.register("battle", battle::get);
        RoomHub<RoomHubTest.Box> soccer = hub("soccer", 40, cap);
        open(soccer);
        open(soccer);
        assertThat(cap.usedByOthers("battle")).isEqualTo(108);
        assertThat(cap.used(ServerCapacity.ARENA)).isEqualTo(508);
        cap.register("island", () -> 9_999); // 서버 한도 밖 게임은 무시
        assertThat(cap.used(ServerCapacity.ARENA)).isEqualTo(508);
    }
}
