package com.ssafy.seoulisland.ops.role;

import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.config.WorkerProperties;
import com.ssafy.seoulisland.game.room.RoomDrain;
import com.ssafy.seoulisland.generation.worker.WorkerAuthFilter;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.client.RestClient;

/**
 * 운영 화면 "노드별 역할 · 방 소유 상태" (1번 작업 완료 정의). 관리자만.
 *
 * <p>이 노드(main) 의 drain 상태 + {@code app.roles-peers} (환경 변수 {@code APP_ROLES_PEERS}, 쉼표로 나눈
 * {@code http://127.0.0.1:8083} 같은 주소) 마다 내부 API {@code /api/internal/v1/drain/status} 를 1초 안에 물어 모은다.
 * 꺼진 색 · 죽은 노드는 {@code ok=false} 로 보인다. 응답: {@code nodes[{url, ok, roles, color, draining, rooms, games, owned}]}
 */
@RestController
public class NodeStatusController {

    private final AdminGuard admins;
    private final RoomDrain drain;
    private final List<String> peers;
    private final Map.Entry<String, String> credential;
    private final RestClient http;

    public NodeStatusController(AdminGuard admins, RoomDrain drain, WorkerProperties workers,
            @Value("${app.roles-peers:}") String peers) {
        this.admins = admins;
        this.drain = drain;
        this.peers = Arrays.stream(peers.split("[,\\s]+")).map(String::strip).filter(s -> !s.isEmpty())
                .map(s -> s.replaceAll("/+$", "")).toList();
        this.credential = workers.parsed().entrySet().stream().findFirst().orElse(null);
        SimpleClientHttpRequestFactory f = new SimpleClientHttpRequestFactory();
        f.setConnectTimeout(Duration.ofSeconds(1));
        f.setReadTimeout(Duration.ofSeconds(1));
        this.http = RestClient.builder().requestFactory(f).build();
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
        for (String peer : peers) {
            nodes.add(ask(peer));
        }
        return Map.of("nodes", nodes);
    }

    @SuppressWarnings("unchecked")
    Map<String, Object> ask(String peer) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("url", peer);
        if (credential == null) {
            out.put("ok", false);
            out.put("error", "WORKER_CREDENTIALS 없음");
            return out;
        }
        try {
            Map<String, Object> body = http.get().uri(peer + "/api/internal/v1/drain/status")
                    .header(WorkerAuthFilter.WORKER_ID_HEADER, credential.getKey())
                    .header(WorkerAuthFilter.WORKER_SECRET_HEADER, credential.getValue())
                    .retrieve().body(Map.class);
            out.put("ok", true);
            if (body != null) out.putAll(body);
        } catch (RuntimeException e) {
            out.put("ok", false);
            out.put("error", e.getClass().getSimpleName());
        }
        return out;
    }
}
