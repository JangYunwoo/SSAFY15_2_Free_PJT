package com.ssafy.seoulisland.npc;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * 주민과의 약속 (설계 14-2 9단계, {@code npc_promises(player, npc, action, place, at)}). 잠 · 일 칸처럼 시간 때문에 지금은 안 될 때
 * 대화창 [약속 잡기 ▸ 장소] 로 생긴다. 그 시각에 플레이어가 섬에 있으면 주민이 먼저 말 걸고 동행 세션을 연다 (owner 화면만, D10).
 * <ul>
 *   <li>한 사람 · 한 주민에 하나 (새 약속이 옛 약속을 바꿈)</li>
 *   <li>약속 시각에서 실제 {@link #KEEP} 안에 못 지키면 (섬에 없음 · GPU 쉼 · 이미 같이 다니는 중) 사라진다</li>
 * </ul>
 * 서버 메모리만 쓴다 — 약속은 길어야 실제 몇 분 뒤라 다시 켜면 잊어도 된다 (DB 안 씀).
 */
final class NpcPromises {

    /** 약속 시각 뒤 이만큼 기다린다 (설계: 실제 10분 안 지키면 사라짐) */
    static final Duration KEEP = Duration.ofMinutes(10);
    /** 서버 전체 약속 수 상한 (끝없이 늘지 않게) */
    static final int MAX = 10_000;

    /** 약속 하나: 누구와 · 무엇을 (같이 걷기 · 따라와) · 어디로 · 언제 (서버 시각) */
    record Promise(String npc, UUID player, NpcAction action, String place, Instant at) {
        boolean due(Instant now) {
            return !now.isBefore(at);
        }

        boolean gone(Instant now) {
            return !now.isBefore(at.plus(KEEP));
        }
    }

    /** "{npc}:{player}" → 약속 */
    private final Map<String, Promise> promises = new LinkedHashMap<>();

    private static String key(String npc, UUID player) {
        return npc + ":" + player;
    }

    /** 약속을 잡는다 (같은 사람 · 같은 주민의 옛 약속은 바뀜). 너무 많으면 false */
    synchronized boolean put(Promise p) {
        if (promises.size() >= MAX && !promises.containsKey(key(p.npc(), p.player()))) {
            return false;
        }
        promises.put(key(p.npc(), p.player()), p);
        return true;
    }

    /** 이 사람이 이 주민과 잡은 약속 (지난 약속은 없음 = null) */
    synchronized Promise of(String npc, UUID player, Instant now) {
        Promise p = promises.get(key(npc, player));
        return p == null || p.gone(now) ? null : p;
    }

    /** 시각이 된 약속들 (지킬 차례). 기한이 지난 약속은 지우고 뺀다 */
    synchronized List<Promise> due(Instant now) {
        promises.values().removeIf(p -> p.gone(now));
        return new ArrayList<>(promises.values().stream().filter(p -> p.due(now)).toList());
    }

    /** 지켰거나 버린 약속을 지운다 (그사이 새 약속으로 바뀌었으면 그대로 둠) */
    synchronized void remove(Promise p) {
        promises.remove(key(p.npc(), p.player()), p);
    }
}
