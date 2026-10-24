package com.ssafy.seoulisland.npc;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.OptionalInt;
import java.util.UUID;

/**
 * NPC 대화 자리 (입장 인원 제한). GPU 가 감당하는 만큼만 동시에 LLM 대화를 받고, 나머지는 줄을 세운다.
 * 자리 = 지금 대화 중인 플레이어 (첫 말부터 대화를 맺거나 · 대화창을 닫거나 · {@link #IDLE} 동안 말이 없을 때까지).
 * 모두 꽉 차면 새 사람만 기다리게 하고, 이미 앉은 사람은 끝까지 대화한다 (갑자기 끊지 않게).
 *
 * <p>자리 수는 매번 바깥에서 준다 (붙어 있는 GPU PC 들의 자리 합, {@link NpcLlm#capacity}) — 노트북을 켜면 늘고 끄면 준다.
 * 서버 메모리에만 둔다 (백엔드 한 대 전제).
 */
final class NpcSeats {

    /** 이 동안 말이 없으면 자리를 비운다 */
    static final Duration IDLE = Duration.ofSeconds(60);
    /** 줄에 서서 이 동안 다시 안 물으면 줄에서 뺀다 (떠난 사람) */
    static final Duration WAIT_GONE = Duration.ofSeconds(40);
    /** 한 사람이 자리에 앉아 있는 대략의 시간 (대기 예상 시간 계산용) */
    static final int TURN_SECONDS = 30;

    private final Clock clock;
    private final Map<UUID, Instant> seated = new LinkedHashMap<>();
    private final Map<UUID, Instant> waiting = new LinkedHashMap<>();

    NpcSeats(Clock clock) {
        this.clock = clock;
    }

    /**
     * 말을 걸 때마다 부른다. 자리가 있으면(또는 이미 앉아 있으면) 빈 값, 없으면 줄의 몇 번째인지 (1 부터).
     * capacity 가 {@link Integer#MAX_VALUE} 면 제한 없음 (로컬 개발 · direct 모드)
     */
    synchronized OptionalInt admit(UUID player, int capacity) {
        Instant now = clock.instant();
        seated.values().removeIf(at -> at.isBefore(now.minus(IDLE)));
        waiting.values().removeIf(at -> at.isBefore(now.minus(WAIT_GONE)));
        if (seated.containsKey(player) || capacity == Integer.MAX_VALUE) {
            seated.put(player, now);
            waiting.remove(player);
            return OptionalInt.empty();
        }
        List<UUID> line = new ArrayList<>(waiting.keySet());
        boolean myTurn = line.isEmpty() || line.getFirst().equals(player);
        if (seated.size() < capacity && myTurn) {
            seated.put(player, now);
            waiting.remove(player);
            return OptionalInt.empty();
        }
        waiting.putIfAbsent(player, now);
        waiting.put(player, now); // 다시 물었으니 아직 기다리는 중 (순서는 그대로)
        return OptionalInt.of(new ArrayList<>(waiting.keySet()).indexOf(player) + 1);
    }

    /** 지금 말을 걸면 자리에 앉을 수 있나 (줄에 세우지도, 자리를 잡지도 않고 보기만 — 대화창을 열 때 모드를 미리 알려 줄 때) */
    synchronized boolean wouldSeat(UUID player, int capacity) {
        Instant now = clock.instant();
        seated.values().removeIf(at -> at.isBefore(now.minus(IDLE)));
        waiting.values().removeIf(at -> at.isBefore(now.minus(WAIT_GONE)));
        if (seated.containsKey(player) || capacity == Integer.MAX_VALUE) {
            return true;
        }
        List<UUID> line = new ArrayList<>(waiting.keySet());
        return seated.size() < capacity && (line.isEmpty() || line.getFirst().equals(player));
    }

    /** 대화를 맺었거나 대화창을 닫음 → 자리를 비운다 */
    synchronized void release(UUID player) {
        seated.remove(player);
        waiting.remove(player);
    }

    synchronized int used() {
        Instant now = clock.instant();
        seated.values().removeIf(at -> at.isBefore(now.minus(IDLE)));
        return seated.size();
    }

    synchronized int waiting() {
        Instant now = clock.instant();
        waiting.values().removeIf(at -> at.isBefore(now.minus(WAIT_GONE)));
        return waiting.size();
    }

}
