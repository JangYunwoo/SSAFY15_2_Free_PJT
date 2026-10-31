package com.ssafy.seoulisland.island;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Deque;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * 신고 증거용 섬 채팅 메모리 (server-scale-and-admin F-2 · S4). <b>DB 에 쓰지 않는다</b> — 신고 순간에만
 * {@code player_reports.evidence} 로 복사되고, 서버를 다시 켜면 사라진다.
 *
 * <ul>
 *   <li>회원마다 최근 {@value #PER_PLAYER}줄 링버퍼 (보낸 사람 · 공개 번호 · 장소 · 시각)</li>
 *   <li>{@value #KEEP_MINUTES}분 지난 줄은 1분마다 지운다 (붐비면 50줄이 먼저 닿는다 — 알려진 한계)</li>
 *   <li>스레드 안전: 사람마다 줄 하나를 잠그고, 사람 목록은 ConcurrentHashMap. 섬 tick 을 막지 않을 만큼 가볍다</li>
 * </ul>
 */
@Component
public class IslandChatLog {

    /** 예약 작업 관문: main 역할에서만 · advisory lock 으로 한 번만 (1번 작업 3단계). new 로 만든 테스트에서는 null */
    private com.ssafy.seoulisland.ops.role.MainJobGate mainJobGate;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void mainJobGate(com.ssafy.seoulisland.ops.role.MainJobGate gate) { this.mainJobGate = gate; }

    static final int PER_PLAYER = 50;
    static final long KEEP_MINUTES = 10;

    /** 채팅 한 줄 */
    public record Line(UUID playerId, String publicId, String name, String place, String text, long at) {}

    private final Map<UUID, Deque<Line>> byPlayer = new ConcurrentHashMap<>();

    /** 섬이 채팅을 받을 때 (회원만) */
    public void record(Line line) {
        if (line == null || line.playerId() == null) {
            return;
        }
        // compute: 정리(prune)가 빈 줄을 지우는 것과 겹쳐도 줄을 잃지 않게 키 단위로 원자적
        byPlayer.compute(line.playerId(), (k, q) -> {
            Deque<Line> d = q == null ? new ArrayDeque<>() : q;
            synchronized (d) {
                d.addLast(line);
                while (d.size() > PER_PLAYER) {
                    d.removeFirst();
                }
            }
            return d;
        });
    }

    /** 이 사람의 최근 줄 (오래된 것부터, keepMs 안의 것만) */
    public List<Line> of(UUID playerId, long now) {
        Deque<Line> q = byPlayer.get(playerId);
        if (q == null) {
            return List.of();
        }
        long since = now - KEEP_MINUTES * 60_000;
        synchronized (q) {
            return q.stream().filter(l -> l.at() >= since).toList();
        }
    }

    /** 이 장소에서 sinceMs 뒤에 오간 모든 줄 (시각 순, 최대 limit 줄 — 넘으면 최근 것) */
    public List<Line> around(String place, long sinceMs, int limit) {
        List<Line> out = new ArrayList<>();
        if (place == null) {
            return out;
        }
        for (Deque<Line> q : byPlayer.values()) {
            synchronized (q) {
                for (Line l : q) {
                    if (l.at() >= sinceMs && place.equals(l.place())) {
                        out.add(l);
                    }
                }
            }
        }
        out.sort(Comparator.comparingLong(Line::at));
        return out.size() > limit ? List.copyOf(out.subList(out.size() - limit, out.size())) : out;
    }

    /** 섬 공개 번호 → 회원 (이미 나갔어도 버퍼에 줄이 남아 있으면). 없으면 null */
    public UUID playerIdByPublicId(String publicId) {
        if (publicId == null) {
            return null;
        }
        for (Map.Entry<UUID, Deque<Line>> e : byPlayer.entrySet()) {
            Deque<Line> q = e.getValue();
            synchronized (q) {
                Line last = q.peekLast();
                if (last != null && publicId.equals(last.publicId())) {
                    return e.getKey();
                }
            }
        }
        return null;
    }

    /** 오래된 줄 지우기 (1분마다) */
    @Scheduled(fixedDelay = 60_000)
    public void prune() {
        com.ssafy.seoulisland.ops.role.MainJobGate.runLocal(mainJobGate, this::pruneNow);
    }

    void pruneNow() {
        prune(System.currentTimeMillis());
    }

    void prune(long now) {
        long since = now - KEEP_MINUTES * 60_000;
        byPlayer.forEach((id, q) -> {
            synchronized (q) {
                while (!q.isEmpty() && q.peekFirst().at() < since) {
                    q.removeFirst();
                }
            }
        });
        for (UUID id : List.copyOf(byPlayer.keySet())) {
            byPlayer.computeIfPresent(id, (k, q) -> {
                synchronized (q) {
                    return q.isEmpty() ? null : q;
                }
            });
        }
    }

    /** 테스트용: 지금 들고 있는 사람 수 */
    int players() {
        return byPlayer.size();
    }
}
