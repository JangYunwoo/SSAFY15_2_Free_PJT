package com.ssafy.seoulisland.agent;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * 이동 관측 (작업지시 1번 · 관리자): 접속 중 에이전트의 마지막 하트비트로 누가 무엇으로 어디로 가는지, 누가 막혔는지,
 * 어디가 붐비는지를 한 번에 보여 준다. 값은 실행기가 보낸 실제 상태(agent_heartbeats)만 쓴다.
 */
@Service
public class AgentMovement {

    static final Map<String, String> MODE_LABEL = Map.of("walk", "걷기", "run", "달리기", "car", "차", "subway", "지하철");
    static final Map<String, String> PHASE_LABEL = Map.of("to_station", "역으로", "waiting", "열차 기다림", "riding", "타는 중", "final", "내려서 걷기");
    static final Map<String, String> STUCK_LABEL = Map.of("blocked", "길이 막힘", "no_path", "길 없음");
    /** 이만큼 넘게 막혀 있으면 관리자 경고 (실행기는 5초에 막힘 보고, 20초에 포기) */
    static final int STUCK_WARN_SECONDS = 10;
    static final double CELL_M = 10;
    static final int CROWD_MIN = 3;

    private final JdbcClient db;
    private final AgentAccounts accounts;
    private Clock clock = Clock.systemUTC();

    public AgentMovement(JdbcClient db, AgentAccounts accounts) {
        this.db = db;
        this.accounts = accounts;
    }

    void clock(Clock clock) {
        this.clock = clock;
    }

    static String modeLabel(String mode, String phase) {
        if (mode == null) return null;
        String m = MODE_LABEL.getOrDefault(mode, mode);
        return phase == null ? m : m + " (" + PHASE_LABEL.getOrDefault(phase, phase) + ")";
    }

    static String stuckLabel(String reason) {
        return reason == null ? null : STUCK_LABEL.getOrDefault(reason, "막힘");
    }

    record Beat(UUID playerId, String nickname, Instant at, String place, Float x, Float z, String mode, String phase, String dest,
            String stuck, int stuckSeconds) {
    }

    List<Beat> latest(Instant now) {
        List<Map<String, Object>> agents = accounts.players();
        if (agents.isEmpty()) return List.of();
        String[] ids = agents.stream().map(a -> String.valueOf(a.get("playerId"))).toArray(String[]::new);
        return db.sql("""
                SELECT DISTINCT ON (h.player_id) h.player_id, p.nickname, h.at, h.place, h.x, h.z, h.travel_mode, h.travel_phase,
                       h.dest_place, h.stuck_reason, h.stuck_seconds
                FROM agent_heartbeats h JOIN players p ON p.id = h.player_id
                WHERE h.at >= ? AND h.player_id::text = ANY(?) AND h.state NOT IN ('offline', 'away')
                ORDER BY h.player_id, h.at DESC
                """).params(Timestamp.from(now.minus(AgentBoard.ONLINE)), ids).query((rs, i) -> new Beat(
                rs.getObject(1, UUID.class), rs.getString(2), rs.getTimestamp(3).toInstant(), rs.getString(4),
                (Float) rs.getObject(5, Float.class), (Float) rs.getObject(6, Float.class), rs.getString(7), rs.getString(8),
                rs.getString(9), rs.getString(10), rs.getInt(11))).list();
    }

    /** 지금 막힌 시간: 보고 시각 이후에도 막혀 있다고 보고 경과 시간을 더한다 (다음 보고가 오면 바로 고쳐짐) */
    static long stuckFor(Beat b, Instant now) {
        if (b.stuck() == null) return 0;
        return b.stuckSeconds() + Math.max(0, Duration.between(b.at(), now).getSeconds());
    }

    public Map<String, Object> summary() {
        Instant now = clock.instant();
        List<Beat> beats = latest(now);
        Map<String, Long> byMode = new TreeMap<>();
        List<Map<String, Object>> stuck = new ArrayList<>();
        Map<String, int[]> cells = new LinkedHashMap<>();
        long moving = 0;
        for (Beat b : beats) {
            if (b.mode() != null) {
                moving++;
                byMode.merge(MODE_LABEL.getOrDefault(b.mode(), b.mode()), 1L, Long::sum);
            }
            if (b.stuck() != null) {
                Map<String, Object> s = new LinkedHashMap<>();
                s.put("playerId", b.playerId());
                s.put("nickname", b.nickname());
                s.put("place", b.place());
                s.put("x", b.x());
                s.put("z", b.z());
                s.put("destination", b.dest());
                s.put("reason", stuckLabel(b.stuck()));
                s.put("seconds", stuckFor(b, now));
                stuck.add(s);
            }
            boolean outdoors = b.place() == null || "world".equals(b.place());
            if (outdoors && b.x() != null && b.z() != null) {
                long cx = (long) Math.floor(b.x() / CELL_M), cz = (long) Math.floor(b.z() / CELL_M);
                int[] c = cells.computeIfAbsent(cx + ":" + cz, k -> new int[] { (int) cx, (int) cz, 0, 0 });
                c[2]++;
                if (b.stuck() != null) c[3]++;
            }
        }
        stuck.sort(Comparator.comparingLong((Map<String, Object> m) -> (Long) m.get("seconds")).reversed());
        List<Map<String, Object>> crowded = cells.values().stream().filter(c -> c[2] >= CROWD_MIN || c[3] > 0)
                .sorted(Comparator.<int[]>comparingInt(c -> c[3]).thenComparingInt(c -> c[2]).reversed()).limit(10).map(c -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("x", (c[0] + 0.5) * CELL_M);
                    m.put("z", (c[1] + 0.5) * CELL_M);
                    m.put("agents", c[2]);
                    m.put("stuck", c[3]);
                    return m;
                }).toList();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("at", now);
        out.put("online", beats.size());
        out.put("moving", moving);
        out.put("resting", beats.size() - moving);
        out.put("byMode", byMode);
        out.put("stuckCount", stuck.size());
        out.put("stuckLong", stuck.stream().filter(s -> (Long) s.get("seconds") >= STUCK_WARN_SECONDS).count());
        out.put("stuck", stuck.stream().limit(50).toList());
        out.put("crowded", crowded);
        out.put("cellMeters", CELL_M);
        return out;
    }
}
