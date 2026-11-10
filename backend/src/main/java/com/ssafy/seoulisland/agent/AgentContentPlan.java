package com.ssafy.seoulisland.agent;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 콘텐츠 인구 계획 (작업지시 1번 "콘텐츠 인구 순환" · 운영 부하 기준).
 *
 * <ul>
 *   <li>순환 콘텐츠(미니게임 · 카지노 · 농장 층)마다 활성이면 에이전트 최소 {@link #MIN_AGENTS}명 (수용 · 사람 몫 안에서)</li>
 *   <li>부하가 높으면 콘텐츠당 인원을 3 아래로 줄이지 않고 <b>활성 콘텐츠 수</b>를 줄인다 (밀도 유지)</li>
 *   <li>사람이 있는 콘텐츠는 늘 활성 (사람이 함께할 에이전트를 원함), 나머지는 {@link #WINDOW_MINUTES}분마다 돌아가며 활성
 *       → 한 에이전트가 한 콘텐츠에 고정되지 않고 섬 · 콘텐츠를 순환</li>
 *   <li>비활성 · 사람 없음 콘텐츠는 PAUSED (에이전트를 보내지 않음, 안에 있던 에이전트는 하던 판을 끝내고 나옴)</li>
 * </ul>
 * 부하 단계: NORMAL (tick p99 &lt; 50ms · CPU &lt; 60%) · HIGH (p99 &lt; 100ms · CPU &lt; 80%) · CRITICAL. 값을 모르면 NORMAL.
 * 순수 함수 — {@link AgentPlaces} 가 5초마다 장소 목록에 적용한다.
 */
final class AgentContentPlan {

    static final int MIN_AGENTS = 3;
    static final int WINDOW_MINUTES = 20;
    static final Set<String> ROTATING = Set.of("minigame", "casino", "farm");

    enum Tier { NORMAL, HIGH, CRITICAL }

    private AgentContentPlan() {
    }

    static Tier tier(Double tickP99Ms, Double cpu) {
        double p = tickP99Ms == null ? 0 : tickP99Ms, c = cpu == null ? 0 : cpu;
        if (p >= 100 || c >= 0.80) return Tier.CRITICAL;
        if (p >= 50 || c >= 0.60) return Tier.HIGH;
        return Tier.NORMAL;
    }

    /** 부하 단계별 활성 콘텐츠 상한 (사람이 있는 곳은 상한과 상관없이 활성) */
    static int tierCap(Tier tier, int rotating) {
        return switch (tier) {
            case NORMAL -> rotating;
            case HIGH -> Math.min(rotating, 6);
            case CRITICAL -> Math.min(rotating, 3);
        };
    }

    /** 돌아가며 고르는 순서: 같은 20분 안에서는 같고, 창이 바뀌면 섞인다 */
    static long rotationKey(String placeId, long window) {
        long h = 1469598103934665603L ^ window;
        for (char ch : placeId.toCharArray()) h = (h ^ ch) * 1099511628211L;
        return h;
    }

    /**
     * rows: AgentPlaces 장소 줄 (placeId · type · capacity · humanReserve · humans · agents · desiredAgents …) — 고쳐서 돌려준다.
     * onlineAgents: 지금 섬에 있는 에이전트 수 (활성 콘텐츠 × 3 을 못 채우면 활성 수를 줄인다)
     */
    static Map<String, Object> apply(List<Map<String, Object>> rows, Tier tier, int onlineAgents, Instant now) {
        long window = now.getEpochSecond() / (WINDOW_MINUTES * 60L);
        List<Map<String, Object>> rotating = new ArrayList<>(rows.stream().filter(r -> ROTATING.contains(String.valueOf(r.get("type")))).toList());
        rotating.sort(Comparator.<Map<String, Object>>comparingInt(r -> -num(r, "humans"))
                .thenComparingLong(r -> rotationKey(String.valueOf(r.get("placeId")), window)));
        int cap = Math.min(tierCap(tier, rotating.size()), Math.max(0, onlineAgents / MIN_AGENTS));
        List<String> active = new ArrayList<>();
        for (Map<String, Object> r : rotating) {
            boolean humans = num(r, "humans") > 0;
            boolean on = humans || active.size() < cap;
            if (on) active.add(String.valueOf(r.get("placeId")));
            int room = Math.max(0, num(r, "capacity") - Math.max(num(r, "humans"), num(r, "humanReserve")));
            int desired = on ? Math.max(num(r, "desiredAgents"), Math.min(MIN_AGENTS, room)) : 0;
            r.put("active", on);
            r.put("minAgents", on ? Math.min(MIN_AGENTS, room) : 0);
            r.put("desiredAgents", desired);
            r.put("need", desired - num(r, "agents"));
            if (!on) r.put("status", "PAUSED");
            else if (num(r, "humans") + num(r, "agents") >= num(r, "capacity")) r.put("status", "FULL");
            else r.put("status", num(r, "agents") > desired ? "OVER" : num(r, "agents") < desired ? "UNDER" : "OK");
        }
        Map<String, Object> plan = new LinkedHashMap<>();
        plan.put("tier", tier.name());
        plan.put("rotating", rotating.size());
        plan.put("maxActive", cap);
        plan.put("active", active);
        plan.put("minAgents", MIN_AGENTS);
        plan.put("windowMinutes", WINDOW_MINUTES);
        plan.put("onlineAgents", onlineAgents);
        return plan;
    }

    private static int num(Map<String, Object> r, String key) {
        return r.get(key) instanceof Number n ? n.intValue() : 0;
    }
}
