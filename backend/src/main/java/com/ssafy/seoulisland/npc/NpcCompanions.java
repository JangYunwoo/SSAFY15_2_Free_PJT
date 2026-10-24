package com.ssafy.seoulisland.npc;

import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * 동행 세션 (설계 10-4). 같이 가기 · 따라와 버튼이 받아들여지면 열린다:
 * {@code Session { npc, owner, party, action, place, startedAt, until }}.
 * <ul>
 *   <li>동행은 owner 와 일행(party: 같은 차 · 같은 놀이 방 · 같이 걷던 사람) 화면에만 분신으로 보인다. 알림 · 동행 중 말풍선도 이 사람들({@link Session#audience})에게만 (D10)</li>
 *   <li>한 주민과 동시에 열 수 있는 세션은 {@link #CAP}개까지 — 넘으면 {@code refuse.busy} ("오늘은 벌써 약속이 꽉 찼어")</li>
 *   <li>한 사람은 한 주민과 세션 하나에만 (owner 든 일행이든)</li>
 * </ul>
 * 서버 메모리만 쓴다 (다시 켜면 모두 닫힘 — 화면도 행동 시간이 다 되면 스스로 계획표 자리로 돌아간다).
 * 섬(Island)을 부르지 않는다: 잠금을 쥔 채 섬을 부르면 섬 알림(memberLeft, 섬 잠금을 쥔 채 옴)과 교착할 수 있어서, 섬은 부르는 쪽이 이 잠금 밖에서 부른다.
 */
final class NpcCompanions {

    /** 한 주민의 동시 세션 상한 (설계 10-4 기본 5) */
    static final int CAP = 5;

    /**
     * @param from 동행 행동의 기준 주민 id (owner 의 섬 주민 id — 차 · 머묾 · 따라가기 기준)
     * @param follow 따라가기 · 차일 때 따라갈 섬 주민 id (owner), 아니면 null
     * @param seq  세션을 연 행동 번호
     */
    record Session(String npc, UUID owner, Set<UUID> party, NpcAction action, String place, Instant startedAt, Instant until,
            String from, String follow, long seq) {

        /** 알림을 받는 사람: owner + 일행 */
        Set<UUID> audience() {
            Set<UUID> all = new LinkedHashSet<>();
            all.add(owner);
            all.addAll(party);
            return all;
        }

        boolean live(Instant now) {
            return until.isAfter(now);
        }

        boolean has(UUID player) {
            return owner.equals(player) || party.contains(player);
        }

        Session with(Set<UUID> more) {
            Set<UUID> p = new LinkedHashSet<>(party);
            p.addAll(more);
            p.remove(owner);
            return new Session(npc, owner, Set.copyOf(p), action, place, startedAt, until, from, follow, seq);
        }

        Session without(UUID player) {
            Set<UUID> p = new LinkedHashSet<>(party);
            p.remove(player);
            return new Session(npc, owner, Set.copyOf(p), action, place, startedAt, until, from, follow, seq);
        }
    }

    /** "{npc}:{owner}" → 세션 */
    private final Map<String, Session> sessions = new LinkedHashMap<>();

    private static String key(String npc, UUID owner) {
        return npc + ":" + owner;
    }

    /** 이 사람이 owner 인 세션 (시간이 지났어도 아직 안 닫혔으면 돌려준다 — 닫는 건 부르는 쪽) */
    synchronized Session owned(String npc, UUID owner) {
        return sessions.get(key(npc, owner));
    }

    /** 이 사람이 owner 든 일행이든 들어 있는 살아 있는 세션 (없으면 null) */
    synchronized Session joined(String npc, UUID player, Instant now) {
        for (Session s : sessions.values()) {
            if (s.npc().equals(npc) && s.live(now) && s.has(player)) {
                return s;
            }
        }
        return null;
    }

    /** 이 주민의 살아 있는 세션 수 */
    synchronized int count(String npc, Instant now) {
        return (int) sessions.values().stream().filter(s -> s.npc().equals(npc) && s.live(now)).count();
    }

    /**
     * 세션을 연다. 상한이 찼으면 null (→ refuse.busy). party 중 이미 이 주민과 다른 세션에 있는 사람은 뺀다 (한 사람은 세션 하나).
     * 상한 검사와 넣기를 한 잠금 안에서 해서 동시에 눌러도 {@link #CAP}개를 넘지 않는다
     */
    synchronized Session open(String npc, UUID owner, Set<UUID> party, NpcAction action, String place, Instant now, Instant until,
            String from, String follow, long seq) {
        if (count(npc, now) >= CAP) {
            return null;
        }
        Set<UUID> p = new LinkedHashSet<>(party);
        p.remove(owner);
        p.removeIf(other -> joined(npc, other, now) != null);
        Session s = new Session(npc, owner, Set.copyOf(p), action, place, now, until, from, follow, seq);
        sessions.put(key(npc, owner), s);
        return s;
    }

    /** 일행을 더한다 (같은 차에 탐 · 같은 방에 들어옴). 정말 새로 들어온 사람만 돌려준다 — 다른 세션에 있는 사람은 안 넣음 */
    synchronized Set<UUID> add(String npc, UUID owner, Set<UUID> more, Instant now) {
        Session s = sessions.get(key(npc, owner));
        if (s == null || !s.live(now)) {
            return Set.of();
        }
        Set<UUID> fresh = new LinkedHashSet<>();
        for (UUID p : more) {
            if (!s.has(p) && joined(npc, p, now) == null) {
                fresh.add(p);
            }
        }
        if (!fresh.isEmpty()) {
            sessions.put(key(npc, owner), s.with(fresh));
        }
        return fresh;
    }

    /** 세션을 닫는다. 정말 닫은 세션을 돌려준다 (이미 닫혔으면 null — 끝 처리를 한 번만) */
    synchronized Session close(String npc, UUID owner, Session expected) {
        Session s = sessions.get(key(npc, owner));
        if (s == null || (expected != null && s.seq() != expected.seq())) {
            return null;
        }
        sessions.remove(key(npc, owner));
        return s;
    }

    /** 일행 한 사람이 섬을 떠남 → 그 사람만 뺀다 */
    synchronized void drop(UUID player) {
        sessions.replaceAll((k, s) -> s.party().contains(player) ? s.without(player) : s);
    }

    /** 이 사람이 owner 인 세션들 (섬을 떠나면 모두 닫는다) */
    synchronized List<Session> ownedBy(UUID owner) {
        return sessions.values().stream().filter(s -> s.owner().equals(owner)).toList();
    }

    /** 시간이 다 된 세션 */
    synchronized List<Session> expired(Instant now) {
        return sessions.values().stream().filter(s -> !s.live(now)).toList();
    }

    /** 살아 있는 세션 모두 (일행 다시 찾기) */
    synchronized List<Session> live(Instant now) {
        return new ArrayList<>(sessions.values().stream().filter(s -> s.live(now)).toList());
    }
}
