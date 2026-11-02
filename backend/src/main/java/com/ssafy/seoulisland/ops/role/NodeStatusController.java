package com.ssafy.seoulisland.ops.role;

import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.game.room.RoomDrain;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 운영 화면 "노드별 역할 · 방 소유 상태" (1번 작업 완료 정의). 관리자만.
 *
 * <p>이 노드(main) 의 drain 상태 + {@link NodePeers} (설정 {@code app.roles-peers}) 마다 내부 API
 * {@code /api/internal/v1/drain/status} 를 1초 안에 물어 모은다. 꺼진 색 · 죽은 노드는 {@code ok=false} 로 보인다.
 * 응답: {@code nodes[{url, ok, roles, color, draining, rooms, games, owned}]} (숫자 묶음 {@code metrics} 는 {@code /admin/ops/overview} 에서)
 */
@RestController
public class NodeStatusController {

    private final AdminGuard admins;
    private final RoomDrain drain;
    private final NodePeers peers;

    public NodeStatusController(AdminGuard admins, RoomDrain drain, NodePeers peers) {
        this.admins = admins;
        this.drain = drain;
        this.peers = peers;
    }

    @GetMapping("/api/v1/admin/ops/nodes")
    public Map<String, Object> nodes(@CurrentPlayer PlayerPrincipal me) {
        admins.require(me.accountId(), "관리자만 볼 수 있습니다.");
        List<Map<String, Object>> nodes = new ArrayList<>();
        Map<String, Object> self = new LinkedHashMap<>();
        self.put("url", "self");
        self.put("ok", true);
        self.putAll(drain.status());
        nodes.add(self);
        for (Map<String, Object> peer : peers.askAll()) {
            Map<String, Object> n = new LinkedHashMap<>(peer);
            n.remove("metrics");
            nodes.add(n);
        }
        return Map.of("nodes", nodes);
    }
}
