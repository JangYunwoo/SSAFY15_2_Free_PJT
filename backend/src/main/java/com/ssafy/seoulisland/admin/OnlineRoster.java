package com.ssafy.seoulisland.admin;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * 관리자 [접속 중] 목록 정리: 섬 메모리의 연결(resident)을 사람 단위로 묶고 실제 사용자 · AI 에이전트 · 손님으로 나눈다.
 *
 * <p>같은 회원이 두 탭 · 다시 붙기 중인 옛 연결로 여러 번 잡혀도 한 명으로 센다. 대표 연결은 살아 있는 연결(다시 연결 중이 아닌 것)을
 * 먼저, 그다음 가장 최근에 들어온 연결로 고른다. 에이전트 여부는 화면이 보낸 값이 아니라 서버 원장(에이전트 카드)으로 정한 집합만 믿는다.
 */
public final class OnlineRoster {

    public static final String HUMAN = "human";
    public static final String AGENT = "agent";
    public static final String GUEST = "guest";

    private OnlineRoster() {
    }

    /**
     * @param live     {@code Island.liveList()} 복사본 (publicId · playerId · name · member · place · joinedAt · away · reconnecting)
     * @param agentIds 서버 원장으로 에이전트라고 확인된 playerId
     * @param activity 에이전트 playerId → 최근 하는 일 (없으면 빈 맵)
     * @param max      섬 정원
     */
    public static Map<String, Object> summarize(List<Map<String, Object>> live, Set<UUID> agentIds,
                                                Map<UUID, String> activity, int max) {
        Map<UUID, List<Map<String, Object>>> byMember = new LinkedHashMap<>();
        List<Map<String, Object>> guests = new ArrayList<>();
        for (Map<String, Object> r : live) {
            UUID id = r.get("playerId") instanceof UUID u ? u : null;
            if (id == null) {
                guests.add(r);
            } else {
                byMember.computeIfAbsent(id, k -> new ArrayList<>()).add(r);
            }
        }
        List<Map<String, Object>> people = new ArrayList<>();
        int humans = 0;
        int agents = 0;
        for (Map.Entry<UUID, List<Map<String, Object>>> e : byMember.entrySet()) {
            List<Map<String, Object>> conns = e.getValue();
            Map<String, Object> best = conns.stream().min(Comparator
                    .comparing((Map<String, Object> r) -> Boolean.TRUE.equals(r.get("reconnecting")))
                    .thenComparing((Map<String, Object> r) -> String.valueOf(r.get("joinedAt")), Comparator.reverseOrder()))
                    .orElseThrow();
            String earliest = conns.stream().map(r -> String.valueOf(r.get("joinedAt"))).min(String::compareTo).orElse(null);
            boolean agent = agentIds.contains(e.getKey());
            if (agent) agents++; else humans++;
            people.add(row(best, agent ? AGENT : HUMAN, conns.size(), earliest, agent ? activity.get(e.getKey()) : null));
        }
        for (Map<String, Object> g : guests) {
            people.add(row(g, GUEST, 1, String.valueOf(g.get("joinedAt")), null));
        }
        people.sort(Comparator.comparing((Map<String, Object> r) -> String.valueOf(r.get("joinedAt"))));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("count", people.size());
        out.put("connections", live.size());
        out.put("max", max);
        out.put("humans", humans + guests.size());
        out.put("members", humans);
        out.put("guests", guests.size());
        out.put("agents", agents);
        out.put("players", people);
        return out;
    }

    private static Map<String, Object> row(Map<String, Object> r, String kind, int connections, String joinedAt,
                                           String activity) {
        boolean reconnecting = Boolean.TRUE.equals(r.get("reconnecting"));
        boolean away = Boolean.TRUE.equals(r.get("away"));
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("publicId", r.get("publicId"));
        m.put("playerId", r.get("playerId"));
        m.put("name", r.get("name"));
        m.put("member", !GUEST.equals(kind));
        m.put("kind", kind);
        m.put("place", r.get("place"));
        m.put("joinedAt", joinedAt);
        m.put("away", away);
        m.put("reconnecting", reconnecting);
        m.put("state", reconnecting ? "reconnecting" : away ? "away" : "active");
        m.put("connections", connections);
        if (activity != null) m.put("activity", activity);
        return m;
    }
}
