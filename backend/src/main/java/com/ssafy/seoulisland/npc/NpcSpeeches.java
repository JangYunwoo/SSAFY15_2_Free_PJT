package com.ssafy.seoulisland.npc;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * NPC 가 방금 한 대사를 잠깐 기억해 두고 id 로만 목소리를 만들게 한다.
 * 아무 글이나 김싸피 목소리로 읽게 할 수 없도록, 목소리 API 는 이 id 만 받는다 (회원마다 최근 5개 · 10분).
 */
@Component
class NpcSpeeches {

    /** 예약 작업 관문: main 역할에서만 · advisory lock 으로 한 번만 (1번 작업 3단계). new 로 만든 테스트에서는 null */
    private com.ssafy.seoulisland.ops.role.MainJobGate mainJobGate;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void mainJobGate(com.ssafy.seoulisland.ops.role.MainJobGate gate) { this.mainJobGate = gate; }

    static final int KEEP = 5;
    static final Duration TTL = Duration.ofMinutes(10);

    record Speech(String id, String npcCode, String text, Instant at, NpcVoiceSettings.Settings settings) {
    }

    private final Map<UUID, Deque<Speech>> byPlayer = new ConcurrentHashMap<>();
    private final Clock clock;

    NpcSpeeches() {
        this(Clock.systemUTC());
    }

    NpcSpeeches(Clock clock) {
        this.clock = clock;
    }

    String put(UUID playerId, String npcCode, String text, NpcVoiceSettings.Settings settings) {
        Speech s = new Speech(UUID.randomUUID().toString(), npcCode, text, clock.instant(), settings);
        Deque<Speech> q = byPlayer.computeIfAbsent(playerId, k -> new ArrayDeque<>());
        synchronized (q) {
            q.addLast(s);
            while (q.size() > KEEP) {
                q.removeFirst();
            }
        }
        return s.id();
    }

    /** 이 회원이 받은 대사, 아니거나 오래됐으면 null */
    Speech get(UUID playerId, String id) {
        Deque<Speech> q = byPlayer.get(playerId);
        if (q == null) {
            return null;
        }
        Instant cutoff = clock.instant().minus(TTL);
        synchronized (q) {
            return q.stream().filter(s -> s.id().equals(id) && s.at().isAfter(cutoff)).findFirst().orElse(null);
        }
    }

    @Scheduled(fixedDelay = 60_000)
    void sweep() {
        com.ssafy.seoulisland.ops.role.MainJobGate.runLocal(mainJobGate, this::sweepNow);
    }

    void sweepNow() {
        Instant cutoff = clock.instant().minus(TTL);
        byPlayer.values().forEach(q -> {
            synchronized (q) {
                q.removeIf(s -> s.at().isBefore(cutoff));
            }
        });
        byPlayer.entrySet().removeIf(e -> e.getValue().isEmpty());
    }
}
