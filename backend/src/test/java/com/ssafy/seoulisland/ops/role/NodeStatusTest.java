package com.ssafy.seoulisland.ops.role;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.config.WorkerProperties;
import com.ssafy.seoulisland.game.room.RoomDrain;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 운영 화면 노드별 역할 · 방 소유 상태 (1번 작업 완료 정의) */
class NodeStatusTest {

    @Test
    @DisplayName("drain 상태에 역할 · 소유한 방 번호가 실린다")
    void 소유_상태() {
        RoomDrain drain = new RoomDrain("green", Duration.ofMinutes(10), Duration.ZERO);
        UUID room = UUID.randomUUID();
        drain.register(new RoomDrain.Part() {
            @Override public String game() { return "soccer"; }
            @Override public int activeRooms() { return 1; }
            @Override public void endAll(String reason, RoomDrain.Rewarder rewarder) { }
            @Override public List<UUID> roomIds() { return List.of(room); }
        });
        Map<String, Object> s = drain.status();
        assertThat(s).containsEntry("color", "green").containsEntry("roles", "all");
        assertThat(s.get("owned")).isEqualTo(Map.of("soccer", List.of(room)));
    }

    @Test
    @DisplayName("닿지 않는 노드 · 자격 증명 없음은 ok=false 로 (화면이 깨지지 않음)")
    void 죽은_노드() {
        RoomDrain drain = new RoomDrain("", Duration.ofMinutes(10), Duration.ZERO);
        WorkerProperties with = new WorkerProperties("w1:secret", Duration.ofMinutes(5), Duration.ofMinutes(1));
        NodeStatusController c = new NodeStatusController(mock(AdminGuard.class), drain, with, " http://127.0.0.1:1/ , ");
        Map<String, Object> dead = c.ask("http://127.0.0.1:1");
        assertThat(dead).containsEntry("ok", false).containsEntry("url", "http://127.0.0.1:1").containsKey("error");

        NodeStatusController none = new NodeStatusController(mock(AdminGuard.class), drain,
                new WorkerProperties("", Duration.ofMinutes(5), Duration.ofMinutes(1)), "");
        assertThat(none.ask("http://127.0.0.1:1")).containsEntry("ok", false).containsEntry("error", "WORKER_CREDENTIALS 없음");
    }
}
