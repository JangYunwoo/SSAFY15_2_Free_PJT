package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.ssafy.seoulisland.game.room.RoomDrain;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;
import java.time.Duration;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 배틀로얄 배포 drain · 색 고정 소켓 (1번 작업 7단계: drain 중 신규 입장 차단과 기존 판 유지) */
class BattleDrainTest {

    final JsonMapper mapper = new JsonMapper();
    final BattleStore store = mock(BattleStore.class);
    final BattleService service = new BattleService(store, mapper);
    final RoomDrain drain = new RoomDrain("blue", Duration.ofMinutes(10), Duration.ZERO);

    {
        service.drain(drain);
    }

    @AfterEach
    void close() {
        service.close();
    }

    PlayerPrincipal player() {
        PlayerPrincipal p = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "참가자");
        when(store.bank(p.playerId())).thenReturn(mapper.readTree("{}"));
        return p;
    }

    @Test
    @DisplayName("입장 응답에 색이 박힌 소켓 주소, drain 상태에 배틀 방 수가 잡힌다")
    void 색_고정_주소() {
        PlayerPrincipal host = player();
        JsonNode room = mapper.valueToTree(service.create(host, null, "한 판", "public"));
        String id = room.path("id").asText();
        assertThat(room.path("ws").asText()).isEqualTo("/ws/blue/battle/" + id);
        assertThat(mapper.valueToTree(service.mine(host.playerId())).path("ws").asText()).isEqualTo("/ws/blue/battle/" + id);
        assertThat(drain.rooms()).isEqualTo(1);
        assertThat(drain.status().get("games").toString()).contains("battle=1");
    }

    @Test
    @DisplayName("drain 중: 새 방 · 빠른 매칭 · 연습 · 새 참가는 503, 이미 들어간 사람은 그대로 돌아온다")
    void drain_중_신규입장_차단() {
        PlayerPrincipal host = player();
        JsonNode room = mapper.valueToTree(service.create(host, null, "한 판", "public"));
        UUID id = UUID.fromString(room.path("id").asText());
        PlayerPrincipal inside = player();
        service.join(inside, id, null);

        drain.begin();

        assertDraining(() -> service.create(player(), null, "새 판", "public"));
        assertDraining(() -> service.queue(player(), null));
        assertDraining(() -> service.practice(player(), null));
        assertDraining(() -> service.join(player(), id, null));

        // 이미 참가한 사람: 같은 방 · 같은 색 주소
        JsonNode again = mapper.valueToTree(service.join(inside, id, null));
        assertThat(again.path("id").asText()).isEqualTo(id.toString());
        assertThat(again.path("ws").asText()).isEqualTo("/ws/blue/battle/" + id);
        assertThat(service.room(id).players).containsKeys(host.playerId(), inside.playerId());
        assertThat(drain.rooms()).isEqualTo(1);
    }

    @Test
    @DisplayName("drain 이 없으면(직접 만든 서비스) 예전 응답 그대로 — ws 없음")
    void drain_없음() {
        BattleService plain = new BattleService(store, mapper);
        try {
            JsonNode room = mapper.valueToTree(plain.create(player(), null, "한 판", "public"));
            assertThat(room.has("ws")).isFalse();
        } finally {
            plain.close();
        }
    }

    private static void assertDraining(Runnable call) {
        assertThatThrownBy(call::run).isInstanceOfSatisfying(ApiProblem.class,
                e -> assertThat(e.code()).isEqualTo("ROOMS_DRAINING"));
    }
}
