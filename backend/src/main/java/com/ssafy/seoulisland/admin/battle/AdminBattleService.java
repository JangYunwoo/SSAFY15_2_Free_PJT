package com.ssafy.seoulisland.admin.battle;

import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.ops.role.NodePeers;
import com.ssafy.seoulisland.survival.BattleAdminInternalController;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.HttpMethod;
import org.springframework.stereotype.Service;
import tools.jackson.databind.json.JsonMapper;

/**
 * 진행 중 배틀 모으기 · 강제 종료 전달 (5번 추가할 일 A-2).
 *
 * <p>배틀 방은 arena 프로세스 메모리에 있다. 같은 프로세스에 arena 가 있으면(통합 모드 · 로컬 · 테스트) 바로 부르고,
 * 설정 {@code app.roles-peers} 의 노드마다 내부 API {@code /api/internal/v1/battle/matches} 를 {@link NodePeers} 로 묻는다
 * (워커 비밀 헤더 · 1초 타임아웃). 그 경로가 없는 노드(racing · main)는 404 → "배틀 없음" 으로 건너뛴다.
 *
 * <p>화면이 보낸 값은 방 id · 사유뿐. 관리자 id · IP · 요청 id 는 여기서 세션 · 요청으로 채워 넘긴다.
 */
@Service
public class AdminBattleService {

    static final String INTERNAL = "/api/internal/v1/battle/matches";

    private final ObjectProvider<BattleAdminInternalController> local;
    private final NodePeers peers;
    private final JsonMapper json;

    public AdminBattleService(ObjectProvider<BattleAdminInternalController> local, NodePeers peers, JsonMapper json) {
        this.local = local;
        this.peers = peers;
        this.json = json;
    }

    /** {nodes:[{url, ok, color, battle, error?}], items:[…], tick:{노드 url: {lagP99Ms, timeP99Ms, errors}}} */
    @SuppressWarnings("unchecked")
    public Map<String, Object> list() {
        List<Map<String, Object>> nodes = new ArrayList<>();
        List<Object> items = new ArrayList<>();
        Map<String, Object> tick = new LinkedHashMap<>();
        BattleAdminInternalController self = local.getIfAvailable();
        if (self != null) {
            Map<String, Object> body = self.list();
            Map<String, Object> node = node("self", true);
            node.put("color", ((Map<String, Object>) body.get("node")).get("color"));
            node.put("battle", true);
            nodes.add(node);
            items.addAll((List<Object>) body.get("items"));
            tick.put("self", body.get("tick"));
        }
        for (String peer : peers.peers()) {
            NodePeers.Reply reply = peers.call(peer, HttpMethod.GET, INTERNAL, null);
            Map<String, Object> node = node(peer, reply.reached() && (reply.status() == 200 || reply.status() == 404));
            if (reply.status() == 200 && reply.body() != null) {
                Object info = reply.body().get("node");
                node.put("color", info instanceof Map<?, ?> m ? m.get("color") : null);
                node.put("battle", true);
                if (reply.body().get("items") instanceof List<?> list) {
                    items.addAll(list);
                }
                tick.put(peer, reply.body().get("tick"));
            } else if (reply.status() == 404) {
                node.put("battle", false);
            } else {
                node.put("error", reply.error() != null ? reply.error() : "HTTP " + reply.status());
            }
            nodes.add(node);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("nodes", nodes);
        out.put("items", items);
        out.put("tick", tick);
        return out;
    }

    /** 방 하나 상세. 어느 노드에도 없으면 404, 못 찾았는데 닿지 않은 노드가 있으면 502 */
    public Map<String, Object> detail(UUID id) {
        BattleAdminInternalController self = local.getIfAvailable();
        if (self != null) {
            try {
                return self.detail(id);
            } catch (ApiProblem e) {
                if (e.status() != 404) throw e;
            }
        }
        return ask(HttpMethod.GET, INTERNAL + "/" + id, null);
    }

    /**
     * 강제 종료. 방이 있는 노드를 찾을 때까지 차례로 부른다 (방 id 는 노드 하나에만 있다).
     * 응답 {ended, alreadyEnded, phaseBefore, auditId, auditSaved}.
     */
    public Map<String, Object> end(UUID id, UUID adminPlayerId, String reason, String requestIp, String requestId) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("adminPlayerId", adminPlayerId.toString());
        body.put("reason", reason);
        body.put("requestIp", requestIp);
        body.put("requestId", requestId);
        BattleAdminInternalController self = local.getIfAvailable();
        if (self != null) {
            try {
                return self.end(id, json.valueToTree(body));
            } catch (ApiProblem e) {
                if (e.status() != 404) throw e;
            }
        }
        return ask(HttpMethod.POST, INTERNAL + "/" + id + "/end", body);
    }

    /** 피어를 차례로: 200 → 그 응답, 404 → 다음 노드, 4xx(400 · 409) → 그 오류 그대로, 연결 실패 · 5xx → 기억해 두고 다음 */
    private Map<String, Object> ask(HttpMethod method, String path, Object body) {
        boolean unreachable = false;
        for (String peer : peers.peers()) {
            NodePeers.Reply reply = peers.call(peer, method, path, body);
            if (reply.status() == 200 && reply.body() != null) {
                return reply.body();
            }
            if (reply.status() == 404) {
                continue;
            }
            if (reply.status() >= 400 && reply.status() < 500 && reply.body() != null && reply.body().get("code") instanceof String code) {
                throw new ApiProblem(reply.status(), code, String.valueOf(reply.body().getOrDefault("message", code)));
            }
            unreachable = true;
        }
        if (unreachable) {
            throw new ApiProblem(502, "BATTLE_NODE_UNREACHABLE", "배틀 서버에 닿지 않아요. 잠시 뒤 다시 시도해 주세요");
        }
        throw new ApiProblem(404, "BATTLE_ROOM_NOT_FOUND", "진행 중인 경기방이 없어요");
    }

    private static Map<String, Object> node(String url, boolean ok) {
        Map<String, Object> node = new LinkedHashMap<>();
        node.put("url", url);
        node.put("ok", ok);
        return node;
    }
}
