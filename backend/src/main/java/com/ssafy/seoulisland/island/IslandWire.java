package com.ssafy.seoulisland.island;

import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;

/**
 * 섬 위치 바이너리 v2 (서버 다듬기 S6, 설계 B-2 · B-3). 프론트 {@code frontend/src/game/netWire.js} 와 같은 모양이다.
 *
 * <p>{@code hello} 에 {@code v:2} 를 실은 클라이언트에게만 {@code state} 를 바이너리 WS 프레임으로 보낸다 (옛 클라이언트는 JSON 그대로).
 * 주민은 섬 안 짧은 번호(join · welcome 의 {@code s})로 가리키고, 장소 {@code pl} · 동승 {@code on} 처럼 드물게 바뀌는 값은
 * 같은 tick 의 JSON 사건 {@code {t:"pl", ps:[{id, pl, on}]}} 로 먼저 보낸다 (보내기 줄은 사건을 state 보다 먼저 보냄).
 *
 * <h3>서버 → 클라이언트 state (모든 수는 big-endian)</h3>
 * <pre>
 * [u8 1] 그다음 주민마다:
 *   u16 짧은 번호 · u8 표시(F_*)
 *   F_POS    i16 x · i16 z          0.02m 단위 (±655m — S0 이 잰 섬 범위 x −198~306 · z −165~189 를 넉넉히)
 *   F_Y      u8 y                   0.25m 단위, 기준 −8m (−8 ~ 55.5m). 255 면 이어서 i16 y (0.01m)
 *   F_YAW    u8 yaw                 256단계 (1.4°)
 *   F_STATUS u8 상태               아래 3비트 동작(idle walk run air sit) · S_CAR 차 있음 · S_DRIVING 타는 중 · S_AWAY 자리 비움
 *   F_CAR    i16 x · i16 z · u8 h   차 자리 (상태에 S_CAR 일 때만)
 *   F_PLACE  (값 없음) 장소 · 동승이 바뀜 — 같은 tick 의 pl 사건에 값이 있음
 *   F_MID    (값 없음) 중간 거리 2Hz (JSON 의 hz:2)
 * </pre>
 * 받는 사람마다 그 주민에 대해 마지막으로 보낸 값과 같은 칸은 뺀다 (B-3). 처음 보내는 주민 · 다시 맞추기(resync)는 모든 칸.
 *
 * <h3>클라이언트 → 서버 move (9B, 차가 있으면 14B)</h3>
 * <pre>
 * [u8 2] [u8 상태] [i16 x 0.02m] [i16 y 0.01m] [i16 z 0.02m] [u8 yaw] (+ [i16 차 x] [i16 차 z] [u8 차 h])
 * </pre>
 * 장소는 싣지 않는다 — 장소가 바뀌면 클라이언트가 그 한 번은 JSON move 로 보낸다.
 *
 * <h3>v3: 보낸 시각 (실시간 동기화 S1, docs/designs/realtime-sync.md A1)</h3>
 * hello 에 {@code v:3} 이면 welcome 도 {@code v:3}. v2 와 같은 모양에 보낸 쪽 {@code performance.now()} ms 를 u16 으로 감싼 {@code ts} 만 붙는다.
 * <ul>
 *   <li>move: 끝에 [u16 ts] → 11B (차 16B)</li>
 *   <li>state: 그 주민의 ts 를 알면 표시에 F_TS(128) · 주민 칸 맨 끝에 u16 ts. v2 받는 사람에게는 F_TS 를 안 씀 (v2 모양 그대로)</li>
 * </ul>
 * 서버는 ts 를 해석하지 않고 주민 칸에 들고 있다가 그대로 전한다 (받는 쪽이 도착 시각 대신 보낸 시각으로 점을 찍음).
 *
 * <h3>v3: 같은 차 빠른 길 rc (실시간 동기화 S2, A2)</h3>
 * 운전자 move 가 오면 tick 을 기다리지 않고 그 차 동승자에게만 운전자 차 자세 하나를 바로 보낸다 (10B).
 * <pre>
 * [u8 3] [u16 운전자 짧은 번호] [u16 ts] [i16 차 x 0.02m] [i16 차 z 0.02m] [u8 차 h]
 * </pre>
 * v3 가 아닌 동승자에게는 JSON {@code {t:"rc", id, ts, x, z, h}}.
 */
final class IslandWire {

    static final int VERSION = 2;
    /** v2 + 보낸 시각 ts (S1) */
    static final int VERSION_TS = 3;
    /** v3 + move 순번 q (14번 T4): 바이너리 move 끝(ts 뒤)에 u16 q. 서버가 재전송 · 순서 역전 · 중복을 버림 */
    static final int VERSION_SEQ = 4;
    static final int KIND_STATE = 1;
    static final int KIND_MOVE = 2;
    /** 서버 → 동승자: 운전자 차 자세만 (S2 빠른 길) */
    static final int KIND_RIDE_CAR = 3;
    static final int RIDE_CAR_BYTES = 10;

    static final double XZ_UNIT = 0.02;
    static final double Y_UNIT = 0.25;
    static final double Y_BASE = -8;
    static final double Y_FINE = 0.01;
    static final int Y_OUT = 255;
    static final double TURN = Math.PI * 2;

    static final int F_POS = 1, F_Y = 2, F_YAW = 4, F_STATUS = 8, F_CAR = 16, F_PLACE = 32, F_MID = 64, F_TS = 128;
    static final int S_ANIM = 7, S_CAR = 8, S_DRIVING = 16, S_AWAY = 32;

    /** 자세 이름 (상태 바이트 3비트 = 8개까지). 순서 = 화면 netWire.js ANIMS · 뒤에만 붙인다. bench 벤치에 앉음 · fish 바다 낚시 중 */
    static final List<String> ANIMS = List.of("idle", "walk", "run", "air", "sit", "bench", "fish", "study");

    static final int MOVE_BYTES = 9;
    static final int MOVE_CAR_BYTES = 14;
    static final int TS_BYTES = 2;
    /** ts 를 모름 (옛 클라이언트) */
    static final int NO_TS = -1;
    static final int SEQ_BYTES = 2;
    /** 순번을 모름 (v3 이하) */
    static final int NO_SEQ = -1;

    private IslandWire() {
    }

    // ---------- 양자화 ----------

    static int qxz(double v) {
        return clamp16(Math.round(v / XZ_UNIT));
    }

    static double dxz(int q) {
        return q * XZ_UNIT;
    }

    /** 0~254 = 0.25m 칸, 범위 밖이면 {@link #Y_OUT} (그때는 {@link #qyFine} 를 같이 보냄) */
    static int qy(double y) {
        long c = Math.round((y - Y_BASE) / Y_UNIT);
        return c >= 0 && c < Y_OUT ? (int) c : Y_OUT;
    }

    static int qyFine(double y) {
        return clamp16(Math.round(y / Y_FINE));
    }

    static double dy(int q, int fine) {
        return q == Y_OUT ? fine * Y_FINE : Y_BASE + q * Y_UNIT;
    }

    /** 각도(라디안, 몇 바퀴든) → 256단계 */
    static int qAngle(double a) {
        double t = a % TURN;
        if (t < 0) {
            t += TURN;
        }
        return (int) Math.round(t / TURN * 256) & 0xFF;
    }

    /** 256단계 → [−π, π) */
    static double dAngle(int q) {
        return (q >= 128 ? q - 256 : q) * TURN / 256;
    }

    private static int clamp16(long v) {
        return (int) Math.max(-32767, Math.min(32767, v));
    }

    static int anim(String a) {
        int i = ANIMS.indexOf(a);
        return i < 0 ? 0 : i;
    }

    // ---------- 주민 하나의 양자화한 자세 ----------

    /** yFine 은 y == Y_OUT 일 때만 의미가 있다. 차가 없으면 cx · cz · ch 는 0 */
    record Pose(int x, int z, int y, int yFine, int yaw, int status, int cx, int cz, int ch) {

        static Pose of(Resident r) {
            int y = qy(r.y);
            int status = anim(r.anim) | (r.carOn ? S_CAR : 0) | (r.carOn && r.carDriving ? S_DRIVING : 0) | (r.away ? S_AWAY : 0);
            return r.carOn
                    ? new Pose(qxz(r.x), qxz(r.z), y, y == Y_OUT ? qyFine(r.y) : 0, qAngle(r.yaw), status, qxz(r.carX), qxz(r.carZ), qAngle(r.carHeading))
                    : new Pose(qxz(r.x), qxz(r.z), y, y == Y_OUT ? qyFine(r.y) : 0, qAngle(r.yaw), status, 0, 0, 0);
        }

        boolean carOn() {
            return (status & S_CAR) != 0;
        }

        /** 받는 쪽이 보는 값 { x, y, z, yaw, a, car{x,z,h,d} | null } (테스트 · 비교용) */
        Map<String, Object> view() {
            Map<String, Object> p = new java.util.LinkedHashMap<>();
            p.put("x", dxz(x));
            p.put("y", dy(y, yFine));
            p.put("z", dxz(z));
            p.put("yaw", dAngle(yaw));
            p.put("a", ANIMS.get(Math.min(status & S_ANIM, ANIMS.size() - 1)));
            p.put("aw", (status & S_AWAY) != 0);
            p.put("car", carOn() ? Map.of("x", dxz(cx), "z", dxz(cz), "h", dAngle(ch), "d", (status & S_DRIVING) != 0) : null);
            return p;
        }
    }

    /** 받는 사람(v2) 쪽: 그 주민에 대해 마지막으로 보낸 자세 · 장소 · 동승 */
    static final class Known {
        Pose pose;
        String place;
        String on;
    }

    // ---------- 쓰기 ----------

    /** 늘어나는 바이트 칸 (섬 tick 안에서 하나를 돌려 씀) */
    static final class Buf {
        byte[] a = new byte[512];
        int n;

        void u8(int v) {
            if (n == a.length) {
                a = Arrays.copyOf(a, a.length * 2);
            }
            a[n++] = (byte) v;
        }

        void u16(int v) {
            u8(v >> 8);
            u8(v);
        }

        byte[] copy() {
            return Arrays.copyOf(a, n);
        }
    }

    static void begin(Buf b) {
        b.n = 0;
        b.u8(KIND_STATE);
    }

    /**
     * 주민 하나를 쓴다. known(받는 사람이 이미 가진 값)과 같은 칸은 뺀다 — null 이면 모든 칸.
     * 뺄 것을 빼고 나니 쓸 칸이 없고 장소도 그대로면 아무것도 안 쓰고 false (양자화 밑의 움직임)
     */
    static boolean record(Buf b, int sid, Pose cur, Pose known, boolean mid, boolean placeChanged) {
        return record(b, sid, cur, known, mid, placeChanged, NO_TS);
    }

    /** ts(0~65535, 모르면 {@link #NO_TS})가 있으면 F_TS 와 함께 주민 칸 끝에 (v3 받는 사람만 넘김). ts 만으로는 쓰지 않음 */
    static boolean record(Buf b, int sid, Pose cur, Pose known, boolean mid, boolean placeChanged, int ts) {
        int f;
        if (known == null) {
            f = F_POS | F_Y | F_YAW | F_STATUS | (cur.carOn() ? F_CAR : 0);
        } else {
            f = 0;
            if (cur.x != known.x || cur.z != known.z) {
                f |= F_POS;
            }
            if (cur.y != known.y || cur.yFine != known.yFine) {
                f |= F_Y;
            }
            if (cur.yaw != known.yaw) {
                f |= F_YAW;
            }
            if (cur.status != known.status) {
                f |= F_STATUS;
            }
            if (cur.carOn() && (!known.carOn() || cur.cx != known.cx || cur.cz != known.cz || cur.ch != known.ch)) {
                f |= F_CAR;
            }
        }
        if (f == 0 && !placeChanged) {
            return false;
        }
        if (placeChanged) {
            f |= F_PLACE;
        }
        if (mid) {
            f |= F_MID;
        }
        if (ts >= 0) {
            f |= F_TS;
        }
        b.u16(sid);
        b.u8(f);
        if ((f & F_POS) != 0) {
            b.u16(cur.x);
            b.u16(cur.z);
        }
        if ((f & F_Y) != 0) {
            b.u8(cur.y);
            if (cur.y == Y_OUT) {
                b.u16(cur.yFine);
            }
        }
        if ((f & F_YAW) != 0) {
            b.u8(cur.yaw);
        }
        if ((f & F_STATUS) != 0) {
            b.u8(cur.status);
        }
        if ((f & F_CAR) != 0) {
            b.u16(cur.cx);
            b.u16(cur.cz);
            b.u8(cur.ch);
        }
        if ((f & F_TS) != 0) {
            b.u16(ts);
        }
        return true;
    }

    // ---------- 읽기 (클라이언트 쪽과 같은 규칙 — 테스트 · 왕복 확인용) ----------

    /** 읽은 주민 하나: 표에 있던 값에 이번 칸을 덮은 자세 */
    record Decoded(int sid, int flags, Pose pose, int ts) {
        boolean mid() {
            return (flags & F_MID) != 0;
        }
    }

    /** state 프레임을 읽어 table(짧은 번호 → 마지막 자세)을 고치고 읽은 주민들을 돌려준다. 모양이 틀리면 IllegalArgumentException */
    static List<Decoded> decode(byte[] frame, Map<Integer, Pose> table) {
        ByteBuffer in = ByteBuffer.wrap(frame);
        if (in.remaining() < 1 || (in.get() & 0xFF) != KIND_STATE) {
            throw new IllegalArgumentException("state 프레임이 아님");
        }
        List<Decoded> out = new ArrayList<>();
        try {
            while (in.hasRemaining()) {
                int sid = in.getShort() & 0xFFFF;
                int f = in.get() & 0xFF;
                Pose p = table.getOrDefault(sid, new Pose(0, 0, qy(0), 0, 0, 0, 0, 0, 0));
                int x = p.x, z = p.z, y = p.y, yFine = p.yFine, yaw = p.yaw, status = p.status, cx = p.cx, cz = p.cz, ch = p.ch;
                if ((f & F_POS) != 0) {
                    x = in.getShort();
                    z = in.getShort();
                }
                if ((f & F_Y) != 0) {
                    y = in.get() & 0xFF;
                    yFine = y == Y_OUT ? in.getShort() : 0;
                }
                if ((f & F_YAW) != 0) {
                    yaw = in.get() & 0xFF;
                }
                if ((f & F_STATUS) != 0) {
                    status = in.get() & 0xFF;
                }
                if ((f & F_CAR) != 0) {
                    cx = in.getShort();
                    cz = in.getShort();
                    ch = in.get() & 0xFF;
                }
                int ts = (f & F_TS) != 0 ? in.getShort() & 0xFFFF : NO_TS;
                if ((status & S_CAR) == 0) {
                    cx = 0;
                    cz = 0;
                    ch = 0;
                }
                Pose next = new Pose(x, z, y, yFine, yaw, status, cx, cz, ch);
                table.put(sid, next);
                out.add(new Decoded(sid, f, next, ts));
            }
        } catch (java.nio.BufferUnderflowException e) {
            throw new IllegalArgumentException("state 프레임이 잘림", e);
        }
        return out;
    }

    // ---------- 클라이언트 → 서버 move ----------

    /** 받은 move. 값은 이미 범위 안 (int16 · 256단계라 NaN · 무한대가 없음). ts 는 v3 의 보낸 시각 (없으면 {@link #NO_TS}) */
    record Move(double x, double y, double z, double yaw, String anim, boolean carOn, boolean driving, double carX, double carZ, double carHeading, int ts, int q) {
    }

    /**
     * 바이너리 move 읽기. 종류 · 길이(9 또는 차가 있으면 14, v3 는 각각 +2B ts) · 쓰지 않는 비트 · 동작 번호가 맞지 않으면 null (무시).
     */
    static Move readMove(ByteBuffer in) {
        int len = in.remaining();
        // v4: ts + q (13B · 18B), v3: ts (11B · 16B), v2: 9B · 14B — 길이가 서로 겹치지 않는다
        boolean withSeq = len == MOVE_BYTES + TS_BYTES + SEQ_BYTES || len == MOVE_CAR_BYTES + TS_BYTES + SEQ_BYTES;
        boolean withTs = withSeq || len == MOVE_BYTES + TS_BYTES || len == MOVE_CAR_BYTES + TS_BYTES;
        int body = len - (withTs ? TS_BYTES : 0) - (withSeq ? SEQ_BYTES : 0);
        if (body != MOVE_BYTES && body != MOVE_CAR_BYTES) {
            return null;
        }
        if ((in.get() & 0xFF) != KIND_MOVE) {
            return null;
        }
        int status = in.get() & 0xFF;
        boolean car = (status & S_CAR) != 0;
        int anim = status & S_ANIM;
        if ((status & ~(S_ANIM | S_CAR | S_DRIVING)) != 0 || anim >= ANIMS.size() || car != (body == MOVE_CAR_BYTES)) {
            return null;
        }
        double x = dxz(in.getShort());
        double y = in.getShort() * Y_FINE;
        double z = dxz(in.getShort());
        double yaw = dAngle(in.get() & 0xFF);
        double cx = 0, cz = 0, ch = 0;
        if (car) {
            cx = dxz(in.getShort());
            cz = dxz(in.getShort());
            ch = dAngle(in.get() & 0xFF);
        }
        int ts = withTs ? in.getShort() & 0xFFFF : NO_TS;
        int q = withSeq ? in.getShort() & 0xFFFF : NO_SEQ;
        if (!Double.isFinite(x + y + z + yaw + cx + cz + ch)) {
            return null;
        }
        return new Move(x, y, z, yaw, ANIMS.get(anim), car, car && (status & S_DRIVING) != 0, cx, cz, ch, ts, q);
    }

    /** move 쓰기 (테스트 · 부하 도구와 같은 모양 확인용) */
    static byte[] move(double x, double y, double z, double yaw, String anim, double[] car, boolean driving) {
        return move(x, y, z, yaw, anim, car, driving, NO_TS);
    }

    /** v3 move (ts 0~65535 를 끝에 붙임, {@link #NO_TS} 면 v2 모양) */
    static byte[] move(double x, double y, double z, double yaw, String anim, double[] car, boolean driving, int ts) {
        return move(x, y, z, yaw, anim, car, driving, ts, NO_SEQ);
    }

    /** v4 move (ts 뒤에 순번 q 0~65535, {@link #NO_SEQ} 면 v3 모양) */
    static byte[] move(double x, double y, double z, double yaw, String anim, double[] car, boolean driving, int ts, int q) {
        Buf b = new Buf();
        b.n = 0;
        b.u8(KIND_MOVE);
        b.u8(anim(anim) | (car != null ? S_CAR : 0) | (car != null && driving ? S_DRIVING : 0));
        b.u16(qxz(x));
        b.u16(qyFine(y));
        b.u16(qxz(z));
        b.u8(qAngle(yaw));
        if (car != null) {
            b.u16(qxz(car[0]));
            b.u16(qxz(car[1]));
            b.u8(qAngle(car[2]));
        }
        if (ts >= 0) {
            b.u16(ts);
            if (q >= 0) {
                b.u16(q);
            }
        }
        return b.copy();
    }

    // ---------- 서버 → 동승자 rc (S2) ----------

    /** 동승자에게 보낼 운전자 차 자세 (ts 0~65535) */
    static byte[] rideCar(int sid, int ts, double x, double z, double h) {
        Buf b = new Buf();
        b.n = 0;
        b.u8(KIND_RIDE_CAR);
        b.u16(sid);
        b.u16(ts);
        b.u16(qxz(x));
        b.u16(qxz(z));
        b.u8(qAngle(h));
        return b.copy();
    }

    /** 읽은 rc (테스트 · 클라이언트와 같은 규칙 확인용) */
    record RideCar(int sid, int ts, double x, double z, double h) {
    }

    /** rc 읽기. 종류 · 길이가 틀리면 null */
    static RideCar readRideCar(byte[] frame) {
        if (frame.length != RIDE_CAR_BYTES || (frame[0] & 0xFF) != KIND_RIDE_CAR) {
            return null;
        }
        ByteBuffer in = ByteBuffer.wrap(frame, 1, RIDE_CAR_BYTES - 1);
        int sid = in.getShort() & 0xFFFF;
        int ts = in.getShort() & 0xFFFF;
        double x = dxz(in.getShort());
        double z = dxz(in.getShort());
        return new RideCar(sid, ts, x, z, dAngle(in.get() & 0xFF));
    }
}
