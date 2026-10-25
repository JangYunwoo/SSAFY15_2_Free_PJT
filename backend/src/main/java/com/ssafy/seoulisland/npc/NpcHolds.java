package com.ssafy.seoulisland.npc;

import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

/**
 * 대화 멈춤 (설계 5-5). 공용 주민에게 말을 걸면 모든 화면에서 그 자리에 멈춘다 — 서버는 위치가 아니라 "언제까지 멈춤" 사건만 알린다 (원칙 2).
 * <ul>
 *   <li>말을 걸 때마다 그 사람 몫 멈춤을 {@link #TURN} 만큼 늘린다. 주민의 멈춤 = 지금 붙잡고 있는 사람들 몫 중 가장 늦은 것</li>
 *   <li>장난 막기: 한 사람 몫은 한 번에 {@link #BUDGET} (실제 3분) 까지. 다 쓰면 {@link #REST} (실제 5분) 동안 그 사람의 대화는 주민을 멈추지 않는다
 *       (대화는 되고 주민은 하던 일을 계속). 대화창을 닫았다 열어도 5분을 쉬기 전엔 같은 몫에서 깎인다</li>
 *   <li>성실한 주민(J)은 일 칸에서 몫이 짧다: × (1 + jp × 0.3)</li>
 * </ul>
 * 서버 메모리만 쓴다 (다시 켜면 모두 풀림 — 화면도 until 이 지나면 스스로 푼다).
 */
final class NpcHolds {

    static final Duration TURN = Duration.ofSeconds(45), BUDGET = Duration.ofMinutes(3), REST = Duration.ofMinutes(5);

    /**
     * @param held    이 사람의 말이 주민을 멈췄나 (몫을 다 썼으면 false)
     * @param until   주민이 멈춰 있는 끝 시각 (모두의 몫 중 가장 늦은 것, 없으면 null)
     * @param changed 주민의 끝 시각이 바뀌었나 (섬에 알릴지)
     */
    record Result(boolean held, Instant until, boolean changed) {
    }

    private static final class Budget {
        Instant start;
        Instant last; // 이 사람 몫이 마지막으로 끝난(끝날) 시각
    }

    private final Map<String, Budget> budgets = new HashMap<>();
    /** 주민 → 붙잡은 사람 → 끝 시각 */
    private final Map<String, Map<UUID, Instant>> active = new HashMap<>();

    synchronized Result hold(String code, UUID player, Instant now, double scale) {
        Instant before = until(code, now);
        Budget b = budgets.computeIfAbsent(code + ":" + player, k -> new Budget());
        if (b.start == null || b.last == null || !now.isBefore(b.last.plus(REST))) {
            b.start = now; // 5분 넘게 쉬었으면 새 몫
        }
        Instant cap = b.start.plusMillis(Math.round(BUDGET.toMillis() * Math.max(0.3, Math.min(1, scale))));
        if (!now.isBefore(cap)) {
            return new Result(false, before, false);
        }
        Instant end = now.plus(TURN).isBefore(cap) ? now.plus(TURN) : cap;
        b.last = end;
        active.computeIfAbsent(code, k -> new HashMap<>()).put(player, end);
        Instant after = until(code, now);
        return new Result(true, after, !after.equals(before));
    }

    /** 대화창을 닫음 → 그 사람 몫을 지금 끝냄. 주민의 새 끝 시각 (아무도 안 붙잡으면 null) · 바뀌었나 */
    synchronized Result release(String code, UUID player, Instant now) {
        Instant before = until(code, now);
        Map<UUID, Instant> m = active.get(code);
        if (m == null || m.remove(player) == null) {
            return new Result(false, before, false);
        }
        Budget b = budgets.get(code + ":" + player);
        if (b != null && b.last != null && b.last.isAfter(now)) {
            b.last = now;
        }
        Instant after = until(code, now);
        return new Result(false, after, !java.util.Objects.equals(before, after));
    }

    /** 지금 주민이 멈춰 있는 끝 시각 (없으면 null) */
    synchronized Instant until(String code, Instant now) {
        Map<UUID, Instant> m = active.get(code);
        if (m == null) {
            return null;
        }
        m.values().removeIf(t -> !t.isAfter(now));
        return m.values().stream().max(Instant::compareTo).orElse(null);
    }

    /** 일 칸 성실함 배율: J 주민(jp &lt; 0)은 일 칸에서 일찍 맺는다 */
    static double scale(NpcPeople.Person p, String doing) {
        return "work".equals(doing) && p.axes().jp() < 0 ? 1 + p.axes().jp() * 0.3 : 1;
    }
}
