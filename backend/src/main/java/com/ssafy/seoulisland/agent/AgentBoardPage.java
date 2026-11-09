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

    private final AgentBoard board;
    private final AgentAccounts accounts;
    private final AgentRoster roster;
    private final org.springframework.beans.factory.ObjectProvider<AgentObservability> observability;
    private final Map<UUID, Cached> cache = new ConcurrentHashMap<>();
    private Clock clock = Clock.systemUTC();

    public AgentBoardPage(AgentBoard board, AgentAccounts accounts, AgentRoster roster,
            org.springframework.beans.factory.ObjectProvider<AgentObservability> observability) {
        this.observability = observability;
        this.board = board;
        this.accounts = accounts;
        this.roster = roster;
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
        Set<String> onDuty = new java.util.HashSet<>();
        Object names = safeView().get("onDuty");
        if (names instanceof List<?> l) l.forEach(n -> onDuty.add(String.valueOf(n)));
        List<Map<String, Object>> rows = new ArrayList<>();
        Set<UUID> alive = new java.util.HashSet<>();
        for (Map<String, Object> a : accounts.players()) {
            UUID id = (UUID) a.get("playerId");
            alive.add(id);
            Cached c = cache.get(id);
            if (c == null || Duration.between(c.at(), now).getSeconds() >= CACHE_SECONDS) {
                c = new Cached(now, summarize(board.row(id, (String) a.get("nickname"), now)));
                cache.put(id, c);
            }
            Map<String, Object> row = new LinkedHashMap<>(c.row());
            row.put("onDuty", onDuty.contains(String.valueOf(row.get("nickname"))));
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
