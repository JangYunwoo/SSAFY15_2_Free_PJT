package com.ssafy.seoulisland.island;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;

import com.ssafy.seoulisland.drawnvehicle.DrawnVehicleService;

import tools.jackson.databind.JsonNode;

/**
 * 친구 차 같이 타기 (docs/designs/car-ride-along.md 1단계: 동승 · 2단계: 운전 바꾸기).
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
 *                  swap.ask {} (주인 차의 동승자) · swap.back {} (운전을 넘겨준 주인: 수락 없이 돌려받기)
 * 서버 → 브라우저  ride.req { req, kind: ride|swap, from, name, ttl } (운전자) · ride.req.gone { req } (운전자)
 *                  ride.denied { reason } (요청자) · ride { driver, riders[], seats{id:좌석}, owner } (모두)
 *                  ride.hold { driver, until, in } (동승자: 운전자 접속이 끊겨 차가 멈춤 · until/in 0 이면 풀림, 14번 T3)
 *                  ride.car { v, x, z, h, park } (이 카드의 차를 이 자리에 둔다: park=false 면 이어서 운전, true 면 세우고 옆에 내림)
 *                  ride.own { v, car } (넘겨받았던 사람: 빌린 차를 지우고 내 카드 · 내 차로, 지금 자리에 내림)
 *                  welcome.ride { driver, seat, riders[], seats, owner } | null (다시 붙은 화면이 동승 상태를 서버 기준으로 되살림)
 * </pre>
 *
 * <p>짧은 끊김 (14번 T3): 소켓이 끊겨도 유예(20초) 동안 같은 {@link Resident} 라 좌석 · 동승자 목록이 그대로 남는다.
 * 운전자가 끊기면 다른 사람에게 넘기지 않고 동승자에게 {@code ride.hold} 만 보낸다 — 유예 안에 돌아오면 풀리고, 아니면
 * 퇴장({@link #gone}) 때 모두 내린다. 동승은 DB 에 저장하지 않으므로 다른 프로세스로 옮겨 가면 이어지지 않는다.
 *
 * <p>운전 바꾸기 (14번 T2): 주인이 운전하는 차의 동승자가 {@code swap.ask} → 주인이 {@code ride.answer} 로 수락하면 {@link #swap}.
 * 운전대만 넘기고 소유(DB)는 그대로이며 <b>주인이 같이 타 있을 때만</b> 성립한다 (주인 없는 대여 없음). 바꾼 상태를 끝내는
 * 길(돌려받기 · 하차 · 끊김 · 섬 떠남 · 친구 끊기 · 차 판매)은 모두 {@link #returnCar} 하나로 간다. 한 차를 운전 중인 주민은
 * 언제나 한 명 — 같은 잠금 안에서 carOn 을 옮기고 같은 블록에서 알림을 줄에 넣는다.
 */
final class IslandRides {

    static final long ASK_TTL_MS = 15_000;
    static final long ASK_GAP_MS = 3_000;
    static final long COOLDOWN_MS = 60_000;
    static final int DECLINES = 3;
    static final double ASK_NEAR = 6, ACCEPT_NEAR = 10;
    /** 동승 좌석 수 (운전석 빼고): 기본 차 · AI 차 3, 그린 탈것 1. 나중에 차 카드에 좌석 수가 생기면 그 값 */
    static final int SEATS_CAR = 3, SEATS_DRAWN = 1;
    /** 운전대가 넘어간 뒤 화면이 따라올 때까지 늦게 온 move 의 차 값을 안 받는 최대 시간 ({@link Resident#handoffAt}) */
    static final long HANDOFF_MS = 3_000;
    /** {@link Resident#handoff}: 넘어간 뒤 기다리는 화면 상태 — 운전 · 세움 · 걷기(빌린 차를 내려놓음) */
    static final int HANDOFF_DRIVE = 1, HANDOFF_PARK = 2, HANDOFF_WALK = 3;

    private static final String RIDE = "ride", SWAP = "swap";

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

        /** 차 카드를 화면에 보낼 모양으로 (null = 기본 차) */
        Map<String, Object> view(IslandVehicles.Card card);

        /** 그린 탈것을 화면에 보낼 모양으로 (null = 없음) */
        Object drawnView(DrawnVehicleService.Shared drawn);

        /** 지표 (14번 T8): 동승이 끝난 사람 수 (이유별) */
        default void ended(String reason, int riders) {
        }

        /** 지표 (14번 T8): 요청자에게 보낸 거절 이유 */
        default void denied(String reason) {
        }
    }

    /** 동승 끝 이유 (지표 {@code island.ride.ended{reason}}, 14번 T8) */
    static final String END_LEAVE = "leave", END_DRIVER_OFF = "driver_off", END_GRACE = "grace", END_RESTART = "restart",
            END_SWAP_RETURN = "swap_return", END_FRIEND = "friend", END_SEATS = "seats";

    /** kind: ride (타고 싶어요) · swap (운전 바꿔 줘요) */
    private record Pending(String id, Resident from, Resident to, long at, String kind) {
        boolean swap() {
            return SWAP.equals(kind);
        }
    }

    private final FriendCheck friends;
    private final Out out;
    private final AtomicLong seq = new AtomicLong();
    private final Map<String, Pending> pending = new LinkedHashMap<>();
    /** "요청자>운전자" → 마지막 요청 시각 · 거절 횟수와 막힌 시각 */
    private final Map<String, Long> lastAsk = new HashMap<>();
    private final Map<String, long[]> declines = new HashMap<>();
    /** 지금 처리 중인 끝 이유 (섬 잠금 안에서만 바뀜). null 이면 각 길의 기본 이유 */
    private String cause;

    IslandRides(FriendCheck friends, Out out) {
        this.friends = friends;
        this.out = out;
    }

    // ---------- 요청 ----------

    /** 이 운전자 차의 동승 좌석 수 (빌린 차는 주인 차 — 그린 탈것은 넘기지 않으므로 차 좌석) */
    static int seatsOf(Resident driver) {
        return driver.lentBy == null && driver.drawn != null ? SEATS_DRAWN : SEATS_CAR;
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
        String why = spam(from, to, RIDE);
        if (why == null) {
            why = reason(from, to, ASK_NEAR, known);
        }
        if (why != null) {
            deny(from, why);
            return;
        }
        request(from, to, RIDE);
    }

    /**
     * 운전 바꿔 달라는 요청 (car-ride-along.md §4 8번): 보낸 사람이 지금 타고 있는 차의 운전자가 그 차 주인이고, 아직 바꾸지
     * 않은 상태여야 한다. 아니면 {@code not-owner} (걷는 중 · 운전 중 · 빌린 차의 동승자 · 넘겨받은 운전자). 요청은 주인에게 간다.
     */
    void swapAsk(Resident from) {
        Resident to = from.seatOf;
        String why = to == null ? "not-owner" : swapReason(from, to);
        if (why == null) {
            why = spam(from, to, SWAP);
        }
        if (why != null) {
            deny(from, why);
            return;
        }
        request(from, to, SWAP);
    }

    /** 도배 막기: 거절 3번이면 60초 · 같은 상대 3초에 1번 · 운전자당 · 요청자당 대기 요청 1개 */
    private String spam(Resident from, Resident to, String kind) {
        long now = System.currentTimeMillis();
        String pair = pair(kind, from, to);
        long[] d = declines.get(pair);
        if (d != null && d[0] >= DECLINES && now - d[1] < COOLDOWN_MS) {
            return "cooldown";
        }
        Long last = lastAsk.get(pair);
        if (last != null && now - last < ASK_GAP_MS) {
            return "busy";
        }
        return pending.values().stream().anyMatch(p -> p.to() == to || p.from() == from) ? "busy" : null;
    }

    private void request(Resident from, Resident to, String kind) {
        long now = System.currentTimeMillis();
        lastAsk.put(pair(kind, from, to), now);
        Pending p = new Pending("q" + seq.incrementAndGet(), from, to, now, kind);
        pending.put(p.id(), p);
        Map<String, Object> msg = new LinkedHashMap<>();
        msg.put("t", "ride.req");
        msg.put("req", p.id());
        msg.put("kind", kind);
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
            long[] d = declines.computeIfAbsent(pair(p.kind(), from, to), k -> new long[2]);
            d[0] = System.currentTimeMillis() - d[1] < COOLDOWN_MS ? d[0] + 1 : 1;
            d[1] = System.currentTimeMillis();
            deny(from, "declined");
            return;
        }
        // 움직임 줄에 남은 두 사람의 move 를 먼저 반영 (운전자가 이미 내렸는데 그 전 상태로 태우거나 넘기지 않게)
        out.drain(to);
        out.drain(from);
        if (p.swap()) {
            // 15초 사이에 주인이 내리거나 · 요청자가 내렸거나 · 이미 바뀌었을 수 있어서 다시 본다
            String why = swapReason(from, to);
            if (why != null) {
                deny(from, why);
                return;
            }
            swap(to, from);
            return;
        }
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
        if (to.lentBy != null) {
            return "busy"; // 빌린 차에는 새로 태우지 않음 (주인 차로 돌아갈 때 주인과 친구가 아닌 동승자가 생기지 않게)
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

    /**
     * 운전을 넘길 수 없는 이유 (없으면 null). from = 요청한 동승자, to = 그 차 운전자(주인). 둘은 이미 같이 타는 친구라
     * (친구를 끊으면 내림) 친구 확인은 다시 하지 않는다 — DB 없음.
     */
    private static String swapReason(Resident from, Resident to) {
        if (from.member == null || to.member == null) {
            return "guest";
        }
        if (from.seatOf != to || to.lentBy != null || from.lentBy != null) {
            return "not-owner"; // 주인이 운전하는 차의 동승자만 · 이미 바꾼 차는 다시 못 바꿈
        }
        if (!from.joined || !to.joined || to.detached()) {
            return "gone";
        }
        if (!"world".equals(from.place) || !"world".equals(to.place)) {
            return "busy";
        }
        if (!to.carOn || !to.carDriving) {
            return "no-car";
        }
        if (to.drawn != null) {
            return "drawn"; // 그린 탈것은 넘기지 않음 (주인 DB 소환 선택이라 넘겨받은 사람 이름으로 보일 길이 없음)
        }
        if (!from.swaps || !to.swaps) {
            return "busy"; // 둘 중 하나가 운전 바꾸기를 모르는 예전 화면
        }
        return null;
    }

    // ---------- 운전 바꾸기 (car-ride-along.md §5, 14번 T2) ----------

    /**
     * 주인 o 가 동승자 f 에게 운전대를 넘긴다. 한 잠금 안에서 차를 옮겨 같은 차가 두 대 · 0대로 보이는 틈이 없다.
     * 좌석: 주인은 f 가 앉았던 좌석으로, f 는 운전석(0). 다른 동승자는 좌석 그대로 f 차(= 같은 차)에.
     */
    private void swap(Resident o, Resident f) {
        long now = System.currentTimeMillis();
        List<Resident> others = new ArrayList<>(o.riders);
        others.remove(f);
        int seat = f.seat;
        // 1. 넘겨받기 전 내 것 기억
        f.ownVehicle = f.vehicle;
        f.ownCar = new Resident.SavedCar(f.carOn, f.carX, f.carZ, f.carHeading);
        f.ownDrawn = f.drawn;
        f.vehicle = o.vehicle;
        f.drawn = null;
        f.lentBy = o;
        // 2. 차를 옮김: f 가 운전, 주인 차는 숨김
        f.carX = o.carX;
        f.carZ = o.carZ;
        f.carHeading = o.carHeading;
        f.carOn = true;
        f.carDriving = true;
        f.x = o.carX;
        f.z = o.carZ;
        o.carOn = false;
        o.carDriving = false;
        handoff(f, HANDOFF_DRIVE, now);
        o.handoff = 0;
        // 3. 자리: 주인은 f 의 좌석으로, 다른 동승자는 f 차에 좌석 그대로
        o.riders.clear();
        f.seatOf = null;
        f.seat = 0;
        o.seatOf = f;
        o.seat = seat;
        f.riders.add(o);
        for (Resident r : others) {
            r.seatOf = f;
            f.riders.add(r);
        }
        f.dirty = true;
        o.dirty = true;
        follow(f);
        out.moved(f);
        // 4 · 5. 알림: 넘겨받은 사람에게 차 → 모두에게 그 사람 차 카드 · 새 운전자 · 옛 운전자 (새 쪽이 먼저)
        out.send(f, carMsg(f.vehicle, f.carX, f.carZ, f.carHeading, false));
        vehicleMsg(f);
        if (f.ownDrawn != null) {
            drawnMsg(f);
        }
        announce(f);
        announce(o);
        drop(p -> p.from() == f || p.to() == f || p.from() == o || p.to() == o, "busy");
    }

    /**
     * 주인이 수락 없이 운전대를 돌려받음 (E5). 주인이 지금 자기 차(넘겨준 차)에 타 있지 않으면 {@code not-owner}.
     */
    void swapBack(Resident o) {
        Resident f = o.seatOf;
        if (f == null || f.lentBy != o) {
            deny(o, "not-owner"); // 바꾼 적 없음 · 내 차가 아님 · 넘겨받은 사람이 보냄 (F3)
            return;
        }
        returnCar(f, false, true, false);
    }

    /**
     * 바꾼 상태를 끝내는 모든 길 (car-ride-along.md §5 returnCar). f = 넘겨받아 운전 중인 사람, 주인 = f.lentBy.
     *
     * @param park     주인 차를 세움 (true: 그 자리에 서고 모두 내림) · 이어서 운전 (false: 주인이 그 자리에서 운전)
     * @param keepRide 주인이 운전하고 f 는 주인 좌석에 그대로 탐 (돌려받기)
     * @param revoked  차 판매 · 무효 (E8): 주인 차를 남기지 않고 주인 카드도 비움
     */
    void returnCar(Resident f, boolean park, boolean keepRide, boolean revoked) {
        Resident o = f.lentBy;
        if (o == null) {
            return;
        }
        long now = System.currentTimeMillis();
        boolean drive = !revoked && (keepRide || !park);
        List<Resident> others = new ArrayList<>(f.riders);
        others.remove(o);
        int ownerSeat = o.seat;
        double x = f.carX, z = f.carZ, h = f.carHeading;
        // 1. 주인 차를 그 자리에 (판매 · 무효면 남기지 않음)
        if (revoked) {
            o.carOn = false;
            o.carDriving = false;
            o.vehicle = null;
        } else {
            o.carX = x;
            o.carZ = z;
            o.carHeading = h;
            o.carOn = true;
            o.carDriving = drive;
            handoff(o, drive ? HANDOFF_DRIVE : HANDOFF_PARK, now);
        }
        o.x = x;
        o.z = z;
        // 2. 넘겨받은 사람은 내 카드 · 내 차 · 그린 탈것으로
        Resident.SavedCar own = f.ownCar;
        f.vehicle = f.ownVehicle;
        f.drawn = f.ownDrawn;
        f.carOn = own != null && own.on() && !keepRide;
        if (f.carOn) {
            f.carX = own.x();
            f.carZ = own.z();
            f.carHeading = own.h();
        }
        f.carDriving = false;
        f.lentBy = null;
        f.ownVehicle = null;
        f.ownCar = null;
        f.ownDrawn = null;
        handoff(f, HANDOFF_WALK, now);
        // 3. 자리
        f.riders.clear();
        o.seatOf = null;
        o.seat = 0;
        if (drive) {
            for (Resident r : others) {
                r.seatOf = o;
                o.riders.add(r);
            }
        } else {
            for (Resident r : others) {
                r.seatOf = null;
                r.seat = 0;
                r.dirty = true;
            }
            out.ended(why(END_SWAP_RETURN), others.size() + 1); // 다른 동승자 + 주인 (주인 차를 세움)
        }
        if (keepRide) {
            f.seatOf = o;
            f.seat = ownerSeat;
            o.riders.add(f);
        }
        o.dirty = true;
        f.dirty = true;
        follow(o);
        out.moved(o);
        // 4 · 5. 주인에게 내 차 (판매 · 무효면 없음), 넘겨받았던 사람에게 내 것 되돌리기 (접속 중일 때만)
        if (!revoked && !o.detached()) {
            out.send(o, carMsg(o.vehicle, x, z, h, !drive));
        }
        if (!f.detached()) {
            Map<String, Object> msg = new LinkedHashMap<>();
            msg.put("t", "ride.own");
            msg.put("v", out.view(f.vehicle));
            msg.put("car", f.carOn ? Map.of("x", f.carX, "z", f.carZ, "h", f.carHeading) : null);
            out.send(f, msg);
        }
        // 6. 모두에게: 넘겨받았던 사람 차 카드 · 그린 탈것 · (무효면 주인 카드 없음) · 새 운전자(주인) · 옛 운전자
        vehicleMsg(f);
        if (f.drawn != null) {
            drawnMsg(f);
        }
        if (revoked) {
            vehicleMsg(o);
        }
        announce(o);
        announce(f);
    }

    /** 넘겨받은 사람의 접속이 끊김 · 바뀜 (E3): 주인이 그 자리에서 이어서 운전. 주인도 끊겨 있으면 세우고 모두 내림 */
    private void handBack(Resident f) {
        returnCar(f, f.lentBy.detached(), false, false);
    }

    /** 차 판매 · 무효 (E8): 넘겨받아 운전 중이던 차가 더는 주인 것이 아님 → 끝내고 넘겨받은 사람은 자기 차로 */
    void revoked(Resident f) {
        returnCar(f, true, false, true);
    }

    /** 다시 붙은 넘겨받은 사람 (화면이 새로 열림 → 빌린 차를 모름): 끊긴 것과 같이 주인에게 돌려줌 */
    void reattached(Resident r) {
        if (r.lentBy != null) {
            handBack(r);
        }
    }

    private static void handoff(Resident r, int kind, long now) {
        r.handoff = kind;
        r.handoffAt = now;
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
     * 넘겨받은 사람이 내리거나 차를 넣거나 섬을 떠나면 주인 차를 그 자리에 세우고 모두 내림 (E2 · E22 · E7).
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
        } else if (r.lentBy != null && (!r.carOn || !r.carDriving || !"world".equals(r.place))) {
            returnCar(r, true, false, false); // 주인이 없는 빌린 차는 없지만 (주인이 늘 동승자) 혹시 남으면 같은 길로
        }
        boolean walking = !(r.carOn && r.carDriving) && "world".equals(r.place);
        boolean driving = r.carOn && r.carDriving && "world".equals(r.place);
        drop(p -> (p.from() == r && !walking && !p.swap()) || (p.to() == r && !driving), "gone");
    }

    /**
     * ride.leave: 동승자가 보내면 그 사람만 내림, 운전자가 보내면 모두 내려 줌. 넘겨받은 운전자는 쓸 수 없다
     * ({@code not-owner}, E8c — 주인을 내려놓고 혼자 몰고 가지 못하게. 그만두려면 차에서 내림).
     */
    void leave(Resident r) {
        if (r.lentBy != null) {
            deny(r, "not-owner");
            return;
        }
        if (r.seatOf != null) {
            off(r);
        } else if (!r.riders.isEmpty()) {
            end(r);
        }
    }

    /**
     * 동승자 한 명을 내림. 내린 자리는 지금 차 자리 (브라우저가 근처 걸을 수 있는 곳을 골라 move 로 보냄).
     * 내리는 사람이 운전을 넘겨준 주인이면 주인 차를 그 자리에 세우고 모두 내림 (E4 · E6 · E7).
     */
    private void off(Resident r) {
        Resident driver = r.seatOf;
        if (driver == null) {
            return;
        }
        drop(p -> p.from() == r && p.swap(), "gone");
        if (driver.lentBy == r) {
            returnCar(driver, true, false, false);
            return;
        }
        driver.riders.remove(r);
        r.seatOf = null;
        r.seat = 0;
        r.dirty = true;
        out.ended(why(END_LEAVE), 1);
        announce(driver);
    }

    /** 운전자 차에서 동승자를 모두 내림 (운전자가 내림 · 차를 넣음 · 섬을 떠남). 빌린 차면 주인 차를 세움 (E2 · E22) */
    void end(Resident driver) {
        if (driver.lentBy != null) {
            returnCar(driver, true, false, false);
            return;
        }
        if (driver.riders.isEmpty()) {
            return;
        }
        for (Resident r : driver.riders) {
            r.seatOf = null;
            r.seat = 0;
            r.dirty = true;
        }
        out.ended(why(END_DRIVER_OFF), driver.riders.size());
        driver.riders.clear();
        announce(driver);
    }

    /** 접속이 끊김 · 섬을 나감 */
    void gone(Resident r) {
        gone(r, false);
    }

    /** grace: 끊긴 채 유예가 지나 나감 (지표 이유 {@code grace}) */
    void gone(Resident r, boolean grace) {
        drop(p -> p.from() == r || p.to() == r, "gone");
        String was = cause;
        cause = grace ? END_GRACE : was;
        try {
            if (r.lentBy != null) {
                handBack(r); // 넘겨받은 사람이 나감 (bye · 강퇴 · 유예 끝): 주인이 이어서 운전 (E3)
            } else if (r.seatOf != null) {
                off(r); // 주인이 나감이면 주인 차를 세우고 모두 내림 (E4)
            } else if (!r.riders.isEmpty()) {
                end(r);
            }
        } finally {
            cause = was;
        }
        lastAsk.keySet().removeIf(k -> k.contains(":" + r.id + ">") || k.endsWith(">" + r.id));
        declines.keySet().removeIf(k -> k.contains(":" + r.id + ">") || k.endsWith(">" + r.id));
    }

    void friendRemoved(UUID a, UUID b) {
        friends.forget(a, b);
        for (Resident r : out.all()) {
            Resident d = r.seatOf;
            if (d != null && r.member != null && d.member != null && pair(r.member.playerId(), d.member.playerId(), a, b)) {
                String was = cause;
                cause = END_FRIEND;
                try {
                    off(r); // 주인 · 넘겨받은 사람 사이면 주인 차를 세우고 모두 내림 (E6)
                } finally {
                    cause = was;
                }
            }
        }
        drop(p -> p.from().member != null && p.to().member != null
                && pair(p.from().member.playerId(), p.to().member.playerId(), a, b), "not-friend");
    }

    /** 0.1초마다: 15초 지난 요청 정리 */
    void tick(long now) {
        drop(p -> now - p.at() >= ASK_TTL_MS, "expired");
    }

    /**
     * 그린 탈것을 소환해 좌석 수가 줄었으면(차 3 → 그린 탈것 1) 넘치는 좌석(번호가 큰 쪽)의 동승자를 내린다 (14번 T1 남은 일).
     * 새 요청은 이미 {@code full} 로 막힌다.
     */
    void fit(Resident driver) {
        int seats = seatsOf(driver);
        boolean changed = false;
        for (Iterator<Resident> it = driver.riders.iterator(); it.hasNext();) {
            Resident r = it.next();
            if (r.seat > seats) {
                it.remove();
                r.seatOf = null;
                r.seat = 0;
                r.dirty = true;
                changed = true;
                out.ended(END_SEATS, 1);
            }
        }
        if (changed) {
            announce(driver);
        }
    }

    // ---------- 짧은 끊김 (14번 T3) ----------

    /**
     * 접속이 끊겨 유예가 시작됨 (until = 유예가 끝나는 시각). 기다리던 요청은 지우고, 운전자면 동승자에게 차가 멈췄다고
     * 알린다 ({@code ride.hold}). 동승자 · 좌석은 그대로 — 유예가 끝나면 {@link #gone} 이 내린다.
     * 넘겨받은 사람이 끊기면 기다리지 않고 바로 주인에게 돌려준다 (14번 T2 — 주인이 그 자리에서 이어서 운전, 다른 동승자는 그대로).
     */
    void detached(Resident r, long until) {
        drop(p -> p.from() == r || p.to() == r, "gone");
        if (r.lentBy != null) {
            handBack(r);
            return;
        }
        hold(r, until);
    }

    /**
     * 같은 주민으로 다시 붙음 (welcome 을 보낸 뒤). 유예 중이던 운전자면(wasDetached) 동승자의 멈춤을 풀고,
     * 내가 탄 차의 운전자가 아직 끊겨 있으면 나에게 멈춤을 알린다 (driverUntil = 그 운전자의 유예 끝 시각, 아니면 0).
     */
    void resumed(Resident r, boolean wasDetached, long driverUntil) {
        if (wasDetached) {
            hold(r, 0);
        }
        Resident d = r.seatOf;
        if (d != null && driverUntil > 0) {
            out.send(r, holdMsg(d, driverUntil));
        }
    }

    private void hold(Resident driver, long until) {
        if (driver.riders.isEmpty()) {
            return;
        }
        Map<String, Object> msg = holdMsg(driver, until);
        for (Resident r : driver.riders) {
            out.send(r, msg);
        }
    }

    private static Map<String, Object> holdMsg(Resident driver, long until) {
        long in = until <= 0 ? 0 : Math.max(0, until - System.currentTimeMillis());
        return Map.of("t", "ride.hold", "driver", driver.id, "until", until <= 0 ? 0 : until, "in", in);
    }

    /** welcome 에 실을 내 동승 상태: 동승 중이면 그 차, 운전 중 동승자가 있으면 내 차, 아니면 null */
    Map<String, Object> view(Resident r) {
        Resident driver = r.seatOf != null ? r.seatOf : (r.riders.isEmpty() ? null : r);
        if (driver == null) {
            return null;
        }
        Map<String, Object> m = car(driver);
        m.remove("t");
        m.put("seat", r.seat);
        return m;
    }

    // ---------- 보내기 ----------

    private void announce(Resident driver) {
        out.riders(driver); // 동승자가 바뀌는 곳(answer · off · end · fit · swap · returnCar)은 모두 여기를 지남
        out.broadcast(car(driver));
    }

    private static Map<String, Object> car(Resident driver) {
        Map<String, Object> msg = new LinkedHashMap<>();
        msg.put("t", "ride");
        msg.put("driver", driver.id);
        msg.put("riders", driver.riders.stream().map(r -> r.id).toList());
        Map<String, Object> seats = new LinkedHashMap<>(); // 예전 화면은 모르는 칸이라 무시 (모두 조수석 한 자리에 그림)
        for (Resident r : driver.riders) {
            seats.put(r.id, r.seat);
        }
        msg.put("seats", seats);
        msg.put("owner", driver.lentBy != null ? driver.lentBy.id : driver.id); // 차 주인 (운전을 넘겨받았으면 주인, 14번 T2)
        return msg;
    }

    private Map<String, Object> carMsg(IslandVehicles.Card card, double x, double z, double h, boolean park) {
        Map<String, Object> msg = new LinkedHashMap<>();
        msg.put("t", "ride.car");
        msg.put("v", out.view(card));
        msg.put("x", x);
        msg.put("z", z);
        msg.put("h", h);
        msg.put("park", park);
        return msg;
    }

    private void vehicleMsg(Resident r) {
        Map<String, Object> msg = new LinkedHashMap<>();
        msg.put("t", "vehicle");
        msg.put("id", r.id);
        msg.put("v", out.view(r.vehicle));
        out.broadcast(msg);
    }

    private void drawnMsg(Resident r) {
        Map<String, Object> msg = new LinkedHashMap<>();
        msg.put("t", "drawn");
        msg.put("id", r.id);
        msg.put("dv", out.drawnView(r.drawn));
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
        out.denied(reason);
        out.send(to, Map.of("t", "ride.denied", "reason", reason));
    }

    private String why(String fallback) {
        return cause != null ? cause : fallback;
    }

    /** 도배 막기 기록 키: 종류(ride · swap)마다 따로 — 방금 타 놓고 바로 운전 바꿔 달라고 해도 3초 간격에 안 걸리게 */
    private static String pair(String kind, Resident from, Resident to) {
        return kind + ":" + from.id + ">" + to.id;
    }

    private static boolean pair(UUID x, UUID y, UUID a, UUID b) {
        return (x.equals(a) && y.equals(b)) || (x.equals(b) && y.equals(a));
    }
}
