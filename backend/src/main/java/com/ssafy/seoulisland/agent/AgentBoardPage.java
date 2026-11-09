package com.ssafy.seoulisland.agent;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * 에이전트 목록 서버 페이지네이션 (2026-11-07, 터미널 2 §4).
 *
 * <p>화면 기본 열은 6개: 이름 · 접속·출근 · 현재 행동 · 현재 목표 · 진행률 · 문제. 긴 목표 전문 · 자산 · 최근 활동은 상세에서.
 * 경고 여러 개는 {@code problems}(개수) + {@code severity}(high|medium|none) 하나로 합친다.
 *
 * <p>한 줄을 만드는 데 질의가 많아서({@link AgentBoard#row}) 줄마다 {@value #CACHE_SECONDS}초 캐시한다 —
 * 운영자가 페이지 · 필터를 바꿔도 50명 이상 전체를 다시 계산하지 않는다. 거르기 · 정렬은 캐시된 줄에서 한다.
 */
@Service
public class AgentBoardPage {

    static final int CACHE_SECONDS = 20;
    static final int MAX_SIZE = 100;
    /** 바로 봐야 하는 문제 (나머지는 medium) */
    static final Set<String> HIGH = Set.of("NO_ACTIVITY_24H", "REPEATED_FAILURE", "SELECTED_NOT_STARTED", "GOAL_BLOCKED", "GOAL_STALLED", "STUCK_NOW");

    public record Query(Integer page, Integer size, String q, String status, String place, String goal, String problem, String sort) {
    }

    record Cached(Instant at, Map<String, Object> row) {
    }

    record Quick(String status, String place, String activity, Instant lastSeenAt) {
        boolean online() { return "접속 중".equals(status) || "자리 비움".equals(status); }
        boolean active() { return "접속 중".equals(status) && activity != null && !"idle".equals(activity); }
    }

    private final AgentBoard board;
    private final AgentAccounts accounts;
    private final AgentRoster roster;
    private final JdbcClient db;
    private final org.springframework.beans.factory.ObjectProvider<AgentObservability> observability;
    private final Map<UUID, Cached> cache = new ConcurrentHashMap<>();
    private Clock clock = Clock.systemUTC();

    public AgentBoardPage(AgentBoard board, AgentAccounts accounts, AgentRoster roster, JdbcClient db,
            org.springframework.beans.factory.ObjectProvider<AgentObservability> observability) {
        this.observability = observability;
        this.board = board;
        this.accounts = accounts;
        this.roster = roster;
        this.db = db;
    }

    void clock(Clock clock) {
        this.clock = clock;
    }

    /** 관리자 명령 뒤에는 캐시를 비워 바로 새 값이 보이게 한다 */
    public void invalidate() {
        cache.clear();
    }

    public Map<String, Object> page(Query query) {
        Instant now = clock.instant();
        List<Map<String, Object>> agents = accounts.players();
        Map<UUID, AgentRoster.Duty> duties = safeDuties();
        if (fast(query)) return fastPage(agents, duties, query, now);
        List<Map<String, Object>> rows = new ArrayList<>();
        Set<UUID> alive = new java.util.HashSet<>();
        for (Map<String, Object> a : agents) {
            UUID id = (UUID) a.get("playerId");
            alive.add(id);
            Map<String, Object> row = row(a, now);
            row.put("onDuty", duties.getOrDefault(id, new AgentRoster.Duty(false, null, "상태 없음")).onDuty());
            rows.add(row);
        }
        cache.keySet().retainAll(alive);
        markAttention(rows, now);
        return slice(rows, query, now);
    }

    /** 상세 화면 한 명 줄 (2026-11-09): 목록 전체를 계산하지 않고 이 에이전트만 (같은 캐시 사용) */
    public Map<String, Object> one(UUID id, String nickname) {
        Instant now = clock.instant();
        Cached c = cache.get(id);
        if (c == null || Duration.between(c.at(), now).getSeconds() >= CACHE_SECONDS) {
            c = new Cached(now, summarize(board.row(id, nickname, now)));
            cache.put(id, c);
        }
        Map<String, Object> row = new LinkedHashMap<>(c.row());
        Object names = safeView().get("onDuty");
        row.put("onDuty", names instanceof List<?> l && l.stream().anyMatch(n -> String.valueOf(n).equals(nickname)));
        List<Map<String, Object>> rows = new ArrayList<>(List.of(row));
        markAttention(rows, now);
        return rows.get(0);
    }

    /** 이름·접속·출근 필터는 비싼 목표/자산 질의를 전체 242명에게 하지 않고, 화면에 보일 한 쪽만 계산한다. */
    private Map<String, Object> fastPage(List<Map<String, Object>> agents, Map<UUID, AgentRoster.Duty> duties, Query raw, Instant now) {
        Query q = raw == null ? new Query(null, null, null, null, null, null, null, null) : raw;
        int size = q.size() == null ? 20 : Math.max(5, Math.min(MAX_SIZE, q.size()));
        String text = q.q() == null ? "" : q.q().strip().toLowerCase(Locale.ROOT);
        String status = q.status() == null ? "all" : q.status();
        Map<UUID, Quick> quick = quick(agents, now);
        List<Map<String, Object>> filtered = agents.stream()
                .filter(a -> text.isEmpty() || String.valueOf(a.get("nickname")).toLowerCase(Locale.ROOT).contains(text))
                .filter(a -> matches(status, quick.get((UUID) a.get("playerId")), duties.get((UUID) a.get("playerId"))))
                .filter(a -> q.place() == null || q.place().isBlank() || q.place().equals(quick.get((UUID) a.get("playerId")).place()))
                .toList();
        int pages = Math.max(1, (filtered.size() + size - 1) / size);
        int page = q.page() == null ? 1 : Math.max(1, Math.min(pages, q.page()));
        int from = Math.min(filtered.size(), (page - 1) * size), to = Math.min(filtered.size(), page * size);
        List<Map<String, Object>> rows = new ArrayList<>();
        for (Map<String, Object> agent : filtered.subList(from, to)) {
            UUID id = (UUID) agent.get("playerId");
            Map<String, Object> row = row(agent, now);
            row.put("onDuty", duties.getOrDefault(id, new AgentRoster.Duty(false, null, "상태 없음")).onDuty());
            rows.add(row);
        }
        markAttention(rows, now);
        Map<String, Long> counts = new LinkedHashMap<>();
        counts.put("all", (long) agents.size());
        counts.put("duty", agents.stream().filter(a -> duties.getOrDefault((UUID) a.get("playerId"), new AgentRoster.Duty(false, null, "")).onDuty()).count());
        counts.put("online", quick.values().stream().filter(Quick::online).count());
        counts.put("active", quick.values().stream().filter(Quick::active).count());
        counts.put("offduty", agents.size() - counts.get("duty"));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("at", now); out.put("agents", rows); out.put("page", page); out.put("size", size);
        out.put("total", (long) filtered.size()); out.put("totalPages", pages); out.put("allAgents", agents.size());
        out.put("places", quick.values().stream().map(Quick::place).filter(p -> p != null && !"-".equals(p)).distinct().sorted().toList());
        out.put("statusCounts", counts); out.put("fast", true);
        return out;
    }

    private Map<String, Object> row(Map<String, Object> agent, Instant now) {
        UUID id = (UUID) agent.get("playerId");
        Cached cached = cache.get(id);
        if (cached == null || Duration.between(cached.at(), now).getSeconds() >= CACHE_SECONDS) {
            cached = new Cached(now, summarize(board.row(id, (String) agent.get("nickname"), now)));
            cache.put(id, cached);
        }
        return new LinkedHashMap<>(cached.row());
    }

    private Map<UUID, Quick> quick(List<Map<String, Object>> agents, Instant now) {
        Map<UUID, Quick> out = new java.util.HashMap<>();
        for (Map<String, Object> a : agents) out.put((UUID) a.get("playerId"), new Quick("접속 안 함", "-", null, null));
        if (agents.isEmpty()) return out;
        db.sql("""
                SELECT p.id,h.at,h.activity,h.state,coalesce(h.place,'-'),coalesce((rc.settings->>'enabled')::boolean,true)
                FROM players p
                LEFT JOIN agent_runtime_controls rc ON rc.player_id=p.id
                LEFT JOIN LATERAL (SELECT at,activity,state,place FROM agent_heartbeats WHERE player_id=p.id ORDER BY at DESC LIMIT 1) h ON true
                WHERE p.id IN (:ids)
                """).param("ids", agents.stream().map(a -> (UUID) a.get("playerId")).toList()).query((rs, i) -> {
                    UUID id = rs.getObject(1, UUID.class);
                    Instant at = rs.getTimestamp(2) == null ? null : rs.getTimestamp(2).toInstant();
                    boolean online = at != null && Duration.between(at, now).compareTo(AgentBoard.ONLINE) <= 0;
                    String status = !rs.getBoolean(6) ? "꺼짐" : online ? ("away".equals(rs.getString(4)) ? "자리 비움" : "접속 중") : "접속 안 함";
                    out.put(id, new Quick(status, rs.getString(5), rs.getString(3), at));
                    return id;
                }).list();
        return out;
    }

    private static boolean matches(String status, Quick q, AgentRoster.Duty duty) {
        if (q == null) return "all".equals(status);
        return switch (status) {
            case "online" -> q.online();
            case "active" -> q.active();
            case "offline" -> "접속 안 함".equals(q.status());
            case "disabled" -> "꺼짐".equals(q.status());
            case "duty" -> duty != null && duty.onDuty();
            case "offduty" -> duty == null || !duty.onDuty();
            default -> true;
        };
    }

    private static boolean fast(Query q) {
        if (q == null) return true;
        String sort = q.sort() == null ? "name" : q.sort();
        String problem = q.problem() == null ? "all" : q.problem();
        return "name".equals(sort) && "all".equals(problem) && (q.goal() == null || q.goal().isBlank());
    }

    private Map<UUID, AgentRoster.Duty> safeDuties() {
        try { return roster.dutySnapshot(); } catch (RuntimeException e) { return Map.of(); }
    }

    /**
     * 터미널 1 관측 원장(같은 원인 5번 이상 연속 실패 = attention)을 문제에 더한다 — 실패 원장을 따로 만들지 않는다.
     * 관측 모듈이 없거나 실패하면 지금 줄 그대로.
     */
    @SuppressWarnings("unchecked")
    void markAttention(List<Map<String, Object>> rows, Instant now) {
        AgentObservability obs = observability == null ? null : observability.getIfAvailable();
        if (obs == null || rows.isEmpty()) return;
        Map<UUID, Map<String, Object>> sums;
        try {
            sums = obs.summaries(rows.stream().map(r -> (UUID) r.get("playerId")).toList(), now);
        } catch (RuntimeException e) {
            return;
        }
        for (Map<String, Object> r : rows) {
            Map<String, Object> s = sums.get((UUID) r.get("playerId"));
            if (s == null || !(s.get("problems") instanceof Map<?, ?> p) || !Boolean.TRUE.equals(p.get("attention"))) continue;
            List<String> labels = new ArrayList<>((List<String>) r.getOrDefault("problemLabels", List.of()));
            labels.add(0, "같은 원인 5번 이상 실패");
            r.put("problemLabels", labels);
            r.put("problems", ((Number) r.get("problems")).intValue() + 1);
            r.put("severity", "high");
            r.put("attention", true);
        }
    }

    private Map<String, Object> safeView() {
        try {
            return roster.view();
        } catch (RuntimeException e) {
            return Map.of();
        }
    }

    /** 표에 쓸 한 줄 요약: 현재 목표 · 진행률 · 문제 수 · 심각도 (원래 줄의 값은 그대로 둔다) */
    @SuppressWarnings("unchecked")
    static Map<String, Object> summarize(Map<String, Object> row) {
        Map<String, Object> out = new LinkedHashMap<>(row);
        List<Map<String, Object>> warnings = row.get("warnings") instanceof List<?> w ? (List<Map<String, Object>>) w : List.of();
        out.put("problems", warnings.size());
        out.put("severity", warnings.isEmpty() ? "none" : warnings.stream().anyMatch(x -> HIGH.contains(String.valueOf(x.get("code")))) ? "high" : "medium");
        out.put("problemLabels", warnings.stream().map(x -> String.valueOf(x.get("label"))).toList());
        return out;
    }

    static Map<String, Object> slice(List<Map<String, Object>> all, Query query, Instant now) {
        Query q = query == null ? new Query(null, null, null, null, null, null, null, null) : query;
        int size = q.size() == null ? 20 : Math.max(5, Math.min(MAX_SIZE, q.size()));
        String text = q.q() == null ? "" : q.q().strip().toLowerCase(Locale.ROOT);
        String status = q.status() == null ? "all" : q.status();
        String goal = q.goal() == null ? "" : q.goal().strip();
        String problem = q.problem() == null ? "all" : q.problem();
        Set<String> places = new TreeSet<>();
        all.forEach(r -> { Object p = r.get("place"); if (p != null && !"-".equals(p)) places.add(String.valueOf(p)); });
        List<Map<String, Object>> rows = all.stream()
                .filter(r -> text.isEmpty() || String.valueOf(r.get("nickname")).toLowerCase(Locale.ROOT).contains(text))
                .filter(r -> switch (status) {
                    case "online" -> "접속 중".equals(r.get("status")) || "자리 비움".equals(r.get("status"));
                    case "offline" -> "접속 안 함".equals(r.get("status"));
                    case "disabled" -> "꺼짐".equals(r.get("status"));
                    case "duty" -> Boolean.TRUE.equals(r.get("onDuty"));
                    default -> true;
                })
                .filter(r -> q.place() == null || q.place().isBlank() || q.place().equals(r.get("place")))
                .filter(r -> goal.isEmpty() || String.valueOf(r.get("goalSummary")).contains(goal) || String.valueOf(r.get("longGoal")).contains(goal))
                .filter(r -> switch (problem) {
                    case "any" -> ((Number) r.get("problems")).intValue() > 0;
                    case "high" -> "high".equals(r.get("severity"));
                    case "none" -> ((Number) r.get("problems")).intValue() == 0;
                    default -> true;
                })
                .sorted(order(q.sort()))
                .toList();
        long total = rows.size();
        int pages = (int) Math.max(1, (total + size - 1) / size);
        int page = q.page() == null ? 1 : Math.max(1, Math.min(pages, q.page()));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("at", now);
        out.put("agents", rows.subList(Math.min(rows.size(), (page - 1) * size), Math.min(rows.size(), page * size)));
        out.put("page", page);
        out.put("size", size);
        out.put("total", total);
        out.put("totalPages", pages);
        out.put("allAgents", all.size());
        out.put("places", List.copyOf(places));
        return out;
    }

    static Comparator<Map<String, Object>> order(String sort) {
        Comparator<Map<String, Object>> byName = Comparator.comparing(r -> String.valueOf(r.get("nickname")));
        Comparator<Map<String, Object>> severity = Comparator.comparingInt(r -> switch (String.valueOf(r.get("severity"))) {
            case "high" -> 0;
            case "medium" -> 1;
            default -> 2;
        });
        return switch (sort == null ? "problems" : sort) {
            case "name" -> byName;
            case "progress" -> Comparator.<Map<String, Object>>comparingDouble(r -> r.get("goalProgress") instanceof Number n ? -n.doubleValue() : 1).thenComparing(byName);
            case "recent" -> Comparator.<Map<String, Object>, String>comparing(r -> String.valueOf(r.get("lastActivityAt")), Comparator.reverseOrder()).thenComparing(byName);
            default -> severity.thenComparing(Comparator.<Map<String, Object>>comparingInt(r -> ((Number) r.get("problems")).intValue()).reversed()).thenComparing(byName);
        };
    }
}
