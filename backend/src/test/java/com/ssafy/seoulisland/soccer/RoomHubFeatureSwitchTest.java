package com.ssafy.seoulisland.soccer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.ssafy.seoulisland.admin.ops.FakeSwitchDb;
import com.ssafy.seoulisland.admin.ops.FeatureSwitch;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

/** RoomHub 기능 스위치 (9번 2-d): ROOM_SOCCER 끄면 새 방 · 새 참가 503, 이미 있는 방 · 이미 들어간 사람은 그대로. */
class RoomHubFeatureSwitchTest {

    final SoccerService service = new SoccerService(JsonMapper.builder().build());

    PlayerPrincipal player() {
        return new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "축구 주민");
    }

    @Test
    @DisplayName("ROOM_SOCCER 끔: 새 방 · 새 참가 503 FEATURE_DISABLED, 돌던 방과 그 안 사람은 그대로, 다시 켜면 풀림")
    void 새_방만_막힘() {
        FakeSwitchDb db = new FakeSwitchDb();
        var switches = db.switches();
        service.hub.switches(switches);

        PlayerPrincipal a = player();
        PlayerPrincipal b = player();
        UUID running = (UUID) service.create(a, "돌던 방", 4, null).get("id");

        db.off(FeatureSwitch.ROOM_SOCCER, "축구 점검 중");
        switches.refresh();

        assertThatThrownBy(() -> service.create(b, "새 방", 2, null)).isInstanceOfSatisfying(ApiV1Exception.class, e -> {
            assertThat(e.code()).isEqualTo(ErrorCode.FEATURE_DISABLED);
            assertThat(e.details()).containsEntry("code", "ROOM_SOCCER").containsEntry("message", "축구 점검 중");
        });
        assertThatThrownBy(() -> service.join(b, running, null)).isInstanceOf(ApiV1Exception.class);
        assertThat(service.rooms).containsOnlyKeys(running);
        assertThat(service.room(running).players).hasSize(1);

        // 이미 들어간 사람의 다시 들어오기(새로고침) · 방 진행은 그대로
        assertThat(service.join(a, running, null)).containsEntry("id", running);
        service.tick();
        assertThat(service.rooms).containsKey(running);

        db.on(FeatureSwitch.ROOM_SOCCER);
        switches.refresh();
        service.join(b, running, null);
        assertThat(service.room(running).players).hasSize(2);
    }

    @Test
    @DisplayName("다른 게임 스위치(ROOM_KART)는 축구를 막지 않는다")
    void 다른_게임() {
        FakeSwitchDb db = new FakeSwitchDb().off(FeatureSwitch.ROOM_KART, null);
        service.hub.switches(db.switches());
        assertThat(service.create(player(), "축구", 2, null)).containsKey("id");
    }
}
