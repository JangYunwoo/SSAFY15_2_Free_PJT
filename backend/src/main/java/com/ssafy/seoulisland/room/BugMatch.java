package com.ssafy.seoulisland.room;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.UUID;

/**
 * 여럿이 하는 벌레 잡기 한 판 (frontend/src/game/minigames/bugs.js 의 규칙을 서버로 옮김).
 *
 * <p>3×3 구멍에 서버가 벌레를 띄우고, 망치질도 서버가 판정한다. 점수는 여기서만 바뀐다.
 * 클라이언트는 "몇 번 구멍을 쳤다"만 보낸다. 같은 벌레를 둘이 치면 먼저 도착한 사람만 점수를 받는다.
 *
 * <p>시각은 모두 호출자가 넘긴 서버 시각(ms)이다. 테스트가 시간을 직접 정할 수 있다.
 * 동기화는 {@link GameRoom} 이 맡는다 (이 클래스는 혼자 잠그지 않음).
 */
final class BugMatch {

    static final int HOLES = 9;
    /** 망치 한 번 휘두르는 시간. 이보다 빠른 연타는 무시한다 (매크로·조작 방지) */
    static final long SWING_MS = 250;
    /** 내려간 뒤에도 이만큼은 맞은 것으로 쳐 준다 (네트워크 지연) */
    static final long LATE_GRACE_MS = 200;
    static final long RISE_MS = 150;
    static final long SINK_MS = 180;
    static final int COMBO_BONUS_AT = 5;

    enum Kind {
        WORM(1, 62), BEETLE(3, 12), LADY(-2, 26);

        final int points;
        final int weight;

        Kind(int points, int weight) {
            this.points = points;
            this.weight = weight;
        }
    }

    record Bug(int id, int hole, Kind kind, long spawnAt, long goneAt) {
        boolean visible(long now) {
            return now >= spawnAt && now < goneAt + LATE_GRACE_MS;
        }
    }

    /** 망치질 결과. {@code bug} 가 null 이면 헛스윙 */
    record Whack(boolean accepted, Bug bug, int points, int score, int combo) {
        static final Whack REJECTED = new Whack(false, null, 0, 0, 0);
    }

    final UUID sessionId = UUID.randomUUID();
    final long startAt;
    final long endsAt;
    private final Random random;
    private final Bug[] holes = new Bug[HOLES];
    private final Map<UUID, Integer> scores = new LinkedHashMap<>();
    private final Map<UUID, Integer> combos = new HashMap<>();
    private final Map<UUID, Long> lastSwing = new HashMap<>();
    private final Map<UUID, Integer> hits = new HashMap<>();
    private long nextSpawnAt;
    private int seq;

    BugMatch(List<UUID> players, long startAt, long durationMs, Random random) {
        this.startAt = startAt;
        this.endsAt = startAt + durationMs;
        this.random = random;
        this.nextSpawnAt = startAt + 500;
        for (UUID p : players) {
            scores.put(p, 0);
        }
    }

    /** now 까지 나와야 할 벌레를 띄운다. 새로 나온 벌레 목록 */
    List<Bug> advance(long now) {
        List<Bug> spawned = new ArrayList<>();
        long until = Math.min(now, endsAt);
        while (nextSpawnAt <= until) {
            long at = nextSpawnAt;
            double prog = (double) (at - startAt) / (endsAt - startAt);
            Bug b = spawn(at, prog);
            if (b != null) {
                spawned.add(b);
            }
            if (prog > 0.45 && random.nextDouble() < 0.35) {
                Bug extra = spawn(at, prog);
                if (extra != null) {
                    spawned.add(extra);
                }
            }
            nextSpawnAt = at + Math.round(Math.max(350, 850 - prog * 500) * (0.7 + random.nextDouble() * 0.6));
        }
        return spawned;
    }

    private Bug spawn(long at, double prog) {
        List<Integer> free = new ArrayList<>();
        for (int h = 0; h < HOLES; h++) {
            if (holes[h] == null || !holes[h].visible(at)) {
                holes[h] = null;
                free.add(h);
            }
        }
        if (free.isEmpty()) {
            return null;
        }
        int hole = free.get(random.nextInt(free.size()));
        int roll = random.nextInt(100);
        Kind kind = Kind.LADY;
        for (Kind k : Kind.values()) {
            if ((roll -= k.weight) < 0) {
                kind = k;
                break;
            }
        }
        long up = Math.round((1.25 - prog * 0.6 + random.nextDouble() * 0.3) * 1000);
        Bug b = new Bug(++seq, hole, kind, at, at + RISE_MS + up + SINK_MS);
        holes[hole] = b;
        return b;
    }

    /** 망치질. 경기 시간 밖 · 참가자가 아님 · 너무 빠른 연타면 거절 */
    Whack whack(UUID player, int hole, long now) {
        if (now < startAt || now >= endsAt || hole < 0 || hole >= HOLES || !scores.containsKey(player)) {
            return Whack.REJECTED;
        }
        Long last = lastSwing.get(player);
        if (last != null && now - last < SWING_MS) {
            return Whack.REJECTED;
        }
        lastSwing.put(player, now);
        advance(now);
        Bug b = holes[hole];
        int score = scores.get(player);
        if (b == null || !b.visible(now)) {
            combos.put(player, 0);
            return new Whack(true, null, 0, score, 0);
        }
        holes[hole] = null; // 먼저 친 사람만
        int combo;
        int points;
        if (b.kind() == Kind.LADY) {
            combo = 0;
            points = Math.max(-score, b.kind().points);
        } else {
            combo = combos.getOrDefault(player, 0) + 1;
            points = b.kind().points + (combo >= COMBO_BONUS_AT ? 1 : 0);
            hits.merge(player, 1, Integer::sum);
        }
        combos.put(player, combo);
        score += points;
        scores.put(player, score);
        return new Whack(true, b, points, score, combo);
    }

    List<Bug> liveBugs(long now) {
        List<Bug> out = new ArrayList<>();
        for (Bug b : holes) {
            if (b != null && b.visible(now)) {
                out.add(b);
            }
        }
        return out;
    }

    int score(UUID player) {
        return scores.getOrDefault(player, 0);
    }

    int hits(UUID player) {
        return hits.getOrDefault(player, 0);
    }

    Map<UUID, Integer> scores() {
        return Map.copyOf(scores);
    }

    static Map<String, Object> view(Bug b) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", b.id());
        m.put("hole", b.hole());
        m.put("kind", b.kind().name().toLowerCase());
        m.put("spawnAt", b.spawnAt());
        m.put("goneAt", b.goneAt());
        return m;
    }
}
