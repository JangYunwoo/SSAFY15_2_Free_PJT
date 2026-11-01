package com.ssafy.seoulisland.island;

import java.util.HashMap;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;

import tools.jackson.databind.JsonNode;

/**
 * 친구 차 같이 타기 (docs/designs/car-ride-along.md 1단계: 동승).
 *
 * <p>걷는 주민이 운전 중인 친구 차에 타고 싶다고 요청 → 운전자가 수락하면 탄다. 좌석은 차 3 · 그린 탈것 1
 * ({@link #seatsOf}), 좌석 번호(1~3)는 서버가 수락 때 비어 있는 가장 작은 번호로 정한다 (브라우저가 보낸 값은 안 받음).
 * 운전자가 차에서 내리거나 차를 넣으면 탄 사람이 전부 내린다.
 * 동승자의 위치(x · y · z)와 차 상태는 브라우저가 보낸 값이 아니라 운전자 차 자리로 서버가 정한다 ({@code Island.pose}).
 * {@link Island} 의 락 안에서만 불린다 (따로 동기화하지 않음). 친구 확인(DB)은 Island 가 잠금 밖에서 먼저 해
 * {@link Friends} 로 넘긴다 — 잠금 안에서는 그 값과 캐시만 본다 (14번 T1).
 *
 * <pre>
 * 브라우저 → 서버  ride.ask { to } · ride.cancel {} · ride.answer { req, ok } · ride.leave {}
 * 서버 → 브라우저  ride.req { req, from, name, ttl } (운전자) · ride.req.gone { req } (운전자)
 *                  ride.denied { reason } (요청자) · ride { driver, riders[], seats{id:좌석} } (모두)
 * </pre>
 */
final class IslandRides {

    static final long ASK_TTL_MS = 15_000;
    static final long ASK_GAP_MS = 3_000;
    static final long COOLDOWN_MS = 60_000;
    static final int DECLINES = 3;
    static final double ASK_NEAR = 6, ACCEPT_NEAR = 10;
    /** 동승 좌석 수 (운전석 빼고): 기본 차 · AI 차 3, 그린 탈것 1. 나중에 차 카드에 좌석 수가 생기면 그 값 */
    static final int SEATS_CAR = 3, SEATS_DRAWN = 1;

    /** 잠금 밖에서 미리 본 친구 여부 (a, b 순서 무관) */
    record Friends(java.util.UUID a, java.util.UUID b, boolean yes) {
        boolean of(java.util.UUID x, java.util.UUID y) {
            return (a.equals(x) && b.equals(y)) || (a.equals(y) && b.equals(x));
        }
    }

    /** 섬으로 보내기 · 주민 찾기 · 동승자 위치가 바뀜 알리기 */
    interface Out {
        void send(Resident to, Map<String, Object> msg);

        void broadcast(Map<String, Object> msg);

        Resident byId(String residentId);

        List<Resident> all();

        void moved(Resident r);

        /** 운전자의 동승자가 바뀜 → 잠금 없이 읽는 복사본(빠른 길 S2)을 새로 */
        void riders(Resident driver);

        /** 이 주민의 움직임 줄(single-writer)에 남은 move 를 지금 반영 (수락 때 낡은 상태로 판정하지 않게) */
        void drain(Resident r);
    }

    private record Pending(String id, Resident from, Resident to, long at) {}

    private final FriendCheck friends;
    private final Out out;
    private final AtomicLong seq = new AtomicLong();
    private final Map<String, Pending> pending = new LinkedHashMap<>();
    /** "요청자>운전자" → 마지막 요청 시각 · 거절 횟수와 막힌 시각 */
    private final Map<String, Long> lastAsk = new HashMap<>();
    private final Map<String, long[]> declines = new HashMap<>();

    IslandRides(FriendCheck friends, Out out) {
        this.friends = friends;
        this.out = out;
    }

    // ---------- 요청 ----------

    /** 이 운전자 차의 동승 좌석 수 */
    static int seatsOf(Resident driver) {
        return driver.drawn != null ? SEATS_DRAWN : SEATS_CAR;
    }

    /** 대기 요청 req 를 받은 운전자가 to 이면 그 요청자 (잠금 밖 친구 확인용), 아니면 null */
    Resident requester(Resident to, String req) {
        Pending p = pending.get(req);
        return p == null || p.to() != to ? null : p.from();
    }

    void ask(Resident from, JsonNode m, Friends known) {
        Resident to = out.byId(m.path("to").isString() ? m.path("to").stringValue() : "");
        if (to == null || !to.joined) {
            deny(from, "gone");
            return;
        }
        long now = System.currentTimeMillis();
        String pair = from.id + ">" + to.id;
        long[] d = declines.get(pair);
        if (d != null && d[0] >= DECLINES && now - d[1] < COOLDOWN_MS) {
            deny(from, "cooldown");
            return;
        }
        Long last = lastAsk.get(pair);
        if (last != null && now - last < ASK_GAP_MS) {
            deny(from, "busy");
            return;
        }
        boolean waiting = pending.values().stream().anyMatch(p -> p.to() == to || p.from() == from);
        String why = waiting ? "busy" : reason(from, to, ASK_NEAR, known);
        if (why != null) {
            deny(from, why);
            return;
        }
        lastAsk.put(pair, now);
        Pending p = new Pending("q" + seq.incrementAndGet(), from, to, now);
        pending.put(p.id(), p);
        Map<String, Object> msg = new LinkedHashMap<>();
        msg.put("t", "ride.req");
        msg.put("req", p.id());
        msg.put("kind", "ride");
        msg.put("from", from.id);
        msg.put("name", from.name);
        msg.put("ttl", ASK_TTL_MS / 1000);
        out.send(to, msg);
    }

    void cancel(Resident from) {
        drop(p -> p.from() == from, null);
    }

    void answer(Resident to, JsonNode m, Friends known) {
        String req = m.path("req").isString() ? m.path("req").stringValue() : "";
        Pending p = pending.get(req);
        if (p == null || p.to() != to) {
            return; // 이미 만료 · 취소됨 (팝업은 ride.req.gone 으로 닫혔음)
        }
        pending.remove(req);
        Resident from = p.from();
        if (!m.path("ok").asBoolean(false)) {
            long[] d = declines.computeIfAbsent(from.id + ">" + to.id, k -> new long[2]);
            d[0] = System.currentTimeMillis() - d[1] < COOLDOWN_MS ? d[0] + 1 : 1;
            d[1] = System.currentTimeMillis();
            deny(from, "declined");
            return;
        }
        // 움직임 줄에 남은 두 사람의 move 를 먼저 반영 (운전자가 이미 내렸는데 그 전 상태로 태우지 않게)
        out.drain(to);
        out.drain(from);
        // 15초 사이에 멀어지거나 · 운전자가 내리거나 · 다른 사람이 먼저 탔거나 · 자리가 찼을 수 있어서 다시 본다
        String why = reason(from, to, ACCEPT_NEAR, known);
        if (why != null) {
            deny(from, why);
            return;
        }
        drop(q -> q.from() == from, "busy");
        from.seatOf = to;
        from.seat = freeSeat(to);
        from.carOn = false; // 동승 중에는 내 차를 보이지 않음 (보낸 차 값도 Island.pose 가 무시)
        from.carDriving = false;
        // 위치가 이미 차와 같아도 on(운전자 id)은 바뀌었다. 다음 state에 반드시 실어 보낸다.
        from.dirty = true;
        to.riders.add(from);
        follow(to);
        announce(to);
    }

    /** 비어 있는 가장 작은 좌석 번호 (1부터) */
    private static int freeSeat(Resident driver) {
        int seat = 1;
        while (taken(driver, seat)) {
            seat++;
        }
        return seat;
    }

    private static boolean taken(Resident driver, int seat) {
        for (Resident r : driver.riders) {
            if (r.seat == seat) {
                return true;
            }
        }
        return false;
    }

    /** 같이 탈 수 없는 이유 (없으면 null). 친구 확인은 맨 마지막 — 잠금 밖에서 본 값(known) 또는 캐시만, DB 는 안 감 */
    private String reason(Resident from, Resident to, double near, Friends known) {
        if (from.member == null || to.member == null) {
            return "guest";
        }
        if (!from.joined || !to.joined) {
            return "gone";
        }
        if (from == to || !"world".equals(from.place) || !"world".equals(to.place)) {
            return "busy";
        }
        if (from.seatOf != null || !from.riders.isEmpty() || (from.carOn && from.carDriving)) {
            return "busy";
        }
        if (!to.carOn || !to.carDriving || to.seatOf != null) {
            return "no-car";
        }
        if (to.riders.size() >= seatsOf(to)) {
            return "full";
        }
        if (Math.hypot(from.x - to.carX, from.z - to.carZ) > near) {
            return "far";
        }
        java.util.UUID a = from.member.playerId(), b = to.member.playerId();
        Boolean yes = known != null && known.of(a, b) ? Boolean.valueOf(known.yes()) : friends.cached(a, b);
        if (yes == null) {
            return "busy"; // 미리 못 봤고 캐시도 없음 (드묾) — 잠금 안에서 DB 를 부르지 않고 다시 요청하게
        }
        if (!yes) {
            return "not-friend";
        }
        return null;
    }

    // ---------- 타는 동안 ----------

    /** 동승자 위치 = 운전자 차 자리 (브라우저가 보낸 x, y, z 는 안 믿음) */
    void follow(Resident driver) {
        for (Resident r : driver.riders) {
            if (r.x != driver.carX || r.z != driver.carZ || r.y != driver.y) {
                r.x = driver.carX;
                r.y = driver.y;
                r.z = driver.carZ;
                r.dirty = true;
                out.moved(r);
            }
        }
    }

    /**
     * 누군가의 move 를 처리한 뒤: 운전자가 내렸거나 섬을 떠났으면 끝, 아니면 동승자를 따라가게.
     * 동승자가 섬을 떠났어도 끝. 요청을 기다리던 사람이 차를 타기 시작했거나 섬을 떠났으면 그 요청도 지움.
     */
    void moved(Resident r) {
        if (r.seatOf != null && !"world".equals(r.place)) {
            off(r);
        }
        if (!r.riders.isEmpty()) {
            if (!r.carOn || !r.carDriving || !"world".equals(r.place)) {
                end(r);
            } else {
                follow(r);
            }
        }
        boolean walking = !(r.carOn && r.carDriving) && "world".equals(r.place);
        boolean driving = r.carOn && r.carDriving && "world".equals(r.place);
        drop(p -> (p.from() == r && !walking) || (p.to() == r && !driving), "gone");
    }

    /** 동승자 내리기 (동승자가 보내면 그 사람만 내림, 운전자가 보내면 모두 내려 줌) */
    void leave(Resident r) {
        if (r.seatOf != null) {
            off(r);
        } else if (!r.riders.isEmpty()) {
            end(r);
        }
    }

    /** 동승자 한 명을 내림. 내린 자리는 지금 차 자리 (브라우저가 근처 걸을 수 있는 곳을 골라 move 로 보냄) */
    private void off(Resident r) {
        Resident driver = r.seatOf;
        if (driver == null) {
            return;
        }
        driver.riders.remove(r);
        r.seatOf = null;
        r.seat = 0;
        r.dirty = true;
        announce(driver);
    }

    /** 운전자 차에서 동승자를 모두 내림 (운전자가 내림 · 차를 넣음 · 섬을 떠남) */
    void end(Resident driver) {
        if (driver.riders.isEmpty()) {
            return;
        }
        for (Resident r : driver.riders) {
            r.seatOf = null;
            r.seat = 0;
            r.dirty = true;
        }
        driver.riders.clear();
        announce(driver);
    }

    /** 접속이 끊김 · 섬을 나감 */
    void gone(Resident r) {
        drop(p -> p.from() == r || p.to() == r, "gone");
        leave(r);
        lastAsk.keySet().removeIf(k -> k.startsWith(r.id + ">") || k.endsWith(">" + r.id));
        declines.keySet().removeIf(k -> k.startsWith(r.id + ">") || k.endsWith(">" + r.id));
    }

    void friendRemoved(UUID a, UUID b) {
        friends.forget(a, b);
        for (Resident r : out.all()) {
            Resident d = r.seatOf;
            if (d != null && r.member != null && d.member != null && pair(r.member.playerId(), d.member.playerId(), a, b)) {
                off(r);
            }
        }
        drop(p -> p.from().member != null && p.to().member != null
                && pair(p.from().member.playerId(), p.to().member.playerId(), a, b), "not-friend");
    }

    /** 0.1초마다: 15초 지난 요청 정리 */
    void tick(long now) {
        drop(p -> now - p.at() >= ASK_TTL_MS, "expired");
    }

    // ---------- 보내기 ----------

    private void announce(Resident driver) {
        out.riders(driver); // 동승자가 바뀌는 곳(answer · off · end)은 모두 여기를 지남
        Map<String, Object> msg = new LinkedHashMap<>();
        msg.put("t", "ride");
        msg.put("driver", driver.id);
        msg.put("riders", driver.riders.stream().map(r -> r.id).toList());
        Map<String, Object> seats = new LinkedHashMap<>(); // 예전 화면은 모르는 칸이라 무시 (모두 조수석 한 자리에 그림)
        for (Resident r : driver.riders) {
            seats.put(r.id, r.seat);
        }
        msg.put("seats", seats);
        out.broadcast(msg);
    }

    /** 조건에 맞는 대기 요청을 지우고 운전자 팝업을 닫음. reason 이 있으면 요청자에게도 알림 */
    private void drop(java.util.function.Predicate<Pending> which, String reason) {
        for (Iterator<Pending> it = pending.values().iterator(); it.hasNext();) {
            Pending p = it.next();
            if (!which.test(p)) {
                continue;
            }
            it.remove();
            out.send(p.to(), Map.of("t", "ride.req.gone", "req", p.id()));
            if (reason != null) {
                deny(p.from(), reason);
            }
        }
    }

    private void deny(Resident to, String reason) {
        out.send(to, Map.of("t", "ride.denied", "reason", reason));
    }

    private static boolean pair(UUID x, UUID y, UUID a, UUID b) {
        return (x.equals(a) && y.equals(b)) || (x.equals(b) && y.equals(a));
    }
}
