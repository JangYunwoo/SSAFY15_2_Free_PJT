package com.ssafy.seoulisland.island;

import java.io.InputStream;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 2호선 트램 (지하철): 서버가 열차를 움직이고 모든 화면은 받은 자리를 그린다 → 같은 열차가 모든 화면에서 같은 역에 선다.
 *
 * <p>규칙은 화면 {@code tramSim.js} 와 같다 (서버에 못 붙은 화면은 그 파일로 혼자 돌림). 노선 값은 {@code shared/tram-line.json}.
 * <ul>
 *   <li>열차는 노선 방향으로 늘 돈다. 시청역에는 항상 10초 서고 다른 역에는 승객이 있을 때만 선다</li>
 *   <li>서기로 하는 건 제때 설 수 있을 때만 (이미 제동 거리 안이면 지나감 → 다음 열차)</li>
 *   <li>앞 열차와 minGap 안으로는 붙지 않는다</li>
 * </ul>
 * {@link Island} 의 락 안에서만 불린다 (따로 동기화하지 않음).
 *
 * <pre>
 * 브라우저 → 서버  tram.wait { from, to } · tram.cancel {} · tram.ride { train, to } (다시 붙었는데 타고 있던 중: 서버가 나를 잊었을 수 있음)
 * 서버 → 브라우저  tram { tr: [[d, v, 서 있는 역 | null], …] } (모두, 0.2초마다) · tram.board { train } · tram.alight { train } (그 사람)
 * </pre>
 */
final class IslandTram {

    static final double BOARD_HOLD = 2;
    static final int SEND_EVERY = 2; // tick (0.1초) 몇 번에 한 번 자리를 보냄

    interface Out {
        void send(Resident to, Map<String, Object> msg);

        void broadcast(Map<String, Object> msg);
    }

    record Station(String id, double d, double scheduledDwell) {}

    record Line(double len, double speed, double ramp, double dwell, double minGap, int trains, List<Station> stations) {
        static Line load(JsonMapper mapper) {
            try (InputStream in = IslandTram.class.getResourceAsStream("/tram-line.json")) {
                JsonNode n = mapper.readTree(in);
                List<Station> st = new ArrayList<>();
                for (JsonNode s : n.path("stations")) {
                    st.add(new Station(s.path("id").asString(), s.path("d").asDouble(), s.path("scheduledDwell").asDouble(0)));
                }
                return new Line(n.path("len").asDouble(), n.path("speed").asDouble(), n.path("ramp").asDouble(), n.path("dwell").asDouble(),
                        n.path("minGap").asDouble(), n.path("trains").asInt(), List.copyOf(st));
            } catch (Exception e) {
                throw new IllegalStateException("shared/tram-line.json 을 읽지 못했어요", e);
            }
        }
    }

    static final class Train {
        double d;
        double v;
        double dwell;
        String at;
        String stopFor;
    }

    private record Wait(String from, String to) {}

    private record Ride(int train, String to) {}

    private final Line line;
    private final Out out;
    private final double accel;
    final List<Train> trains = new ArrayList<>();
    private final Map<Resident, Wait> waiting = new LinkedHashMap<>();
    private final Map<Resident, Ride> riders = new LinkedHashMap<>();
    private long ticks;

    IslandTram(Line line, Out out) {
        this.line = line;
        this.out = out;
        this.accel = line.speed() / line.ramp();
        for (int k = 0; k < line.trains(); k++) {
            Train t = new Train();
            t.d = wrap(k * line.len() / line.trains());
            t.v = line.speed();
            trains.add(t);
        }
    }

    double wrap(double d) {
        double L = line.len();
        return ((d % L) + L) % L;
    }

    private boolean station(String id) {
        return id != null && line.stations().stream().anyMatch(s -> s.id().equals(id));
    }

    /** { t:tram.wait, from, to }: 그 역 승강장에서 기다림. 이미 탔거나 역이 틀리면 무시 */
    void wait(Resident r, JsonNode m) {
        String from = m.path("from").asString(""), to = m.path("to").asString("");
        if (riders.containsKey(r) || from.equals(to) || !station(from) || !station(to)) {
            return;
        }
        waiting.put(r, new Wait(from, to));
    }

    /** { t:tram.ride, train, to }: 다시 붙은 화면이 "이 열차를 타고 있음"을 다시 알림 (이미 알면 그대로) */
    void ride(Resident r, JsonNode m) {
        int k = m.path("train").asInt(-1);
        String to = m.path("to").asString("");
        if (k < 0 || k >= trains.size() || !station(to) || riders.containsKey(r)) {
            return;
        }
        waiting.remove(r);
        riders.put(r, new Ride(k, to));
        trainPresence(r);
    }

    /** 이 열차를 타고 있음 (이동 판정은 재지 않음, 14번 T4) */
    boolean riding(Resident r) {
        return riders.containsKey(r);
    }

    /** 탑승 사실은 서버가 확정한다. 늦게 온 world 자세로 열차 뒤에 몸이 다시 나타나지 않게 한다. */
    private static void trainPresence(Resident r) {
        if (!"train".equals(r.place)) {
            r.place = "train";
            r.spaceAuthorization = null;
            r.dirty = true;
        }
    }

    /** 승강장에서 기다리거나 타고 있음 — 열차 자리(tram)를 꼭 받아야 하는 사람 */
    boolean involved(Resident r) {
        return waiting.containsKey(r) || riders.containsKey(r);
    }

    void cancel(Resident r) {
        waiting.remove(r);
    }

    /** 섬을 떠남: 기다리던 것 · 타고 있던 것 모두 정리 */
    void gone(Resident r) {
        waiting.remove(r);
        riders.remove(r);
    }

    private Station ahead(double d) {
        Station best = null;
        double bx = Double.MAX_VALUE;
        for (Station s : line.stations()) {
            double x = wrap(s.d() - d);
            if (x < 0.01) {
                x += line.len();
            }
            if (x < bx) {
                bx = x;
                best = s;
            }
        }
        return best;
    }

    private boolean demand(int k, String id) {
        for (Wait w : waiting.values()) {
            if (w.from().equals(id)) {
                return true;
            }
        }
        for (Ride r : riders.values()) {
            if (r.train() == k && r.to().equals(id)) {
                return true;
            }
        }
        return false;
    }

    double gapAhead(int k) {
        Train me = trains.get(k);
        double g = Double.MAX_VALUE;
        for (int i = 0; i < trains.size(); i++) {
            if (i != k) {
                double x = wrap(trains.get(i).d - me.d);
                g = Math.min(g, x == 0 ? line.len() : x);
            }
        }
        return g;
    }

    /** 0.1초마다 (섬 tick): 열차를 움직이고, 타고 내린 사람에게 알리고, 몇 tick 에 한 번 모두에게 자리를 보낸다 */
    void tick(double dt) {
        // Island는 이동 요청을 적용한 다음 이 tick을 실행하고, 이후 관심 영역과 state를 계산한다.
        for (Resident r : riders.keySet()) {
            trainPresence(r);
        }
        for (int k = 0; k < trains.size(); k++) {
            step(k, trains.get(k), dt);
        }
        if (++ticks % SEND_EVERY == 0) {
            out.broadcast(state());
        }
    }

    private void step(int k, Train t, double dt) {
        if (t.dwell > 0) {
            boardAt(k, t);
            t.dwell -= dt;
            if (t.dwell <= 0) {
                t.dwell = 0;
                t.at = null;
            }
            return;
        }
        Station s = ahead(t.d);
        double x = wrap(s.d() - t.d);
        if (x < 0.01) {
            x += line.len();
        }
        double brake = t.v * t.v / (2 * accel);
        if (s.scheduledDwell() <= 0 && !demand(k, s.id())) {
            t.stopFor = null;
        } else if (s.id().equals(t.stopFor) || x >= brake - 0.05) {
            t.stopFor = s.id();
        }
        double gap = gapAhead(k) - line.minGap();
        double target = Math.min(t.stopFor != null ? x : Double.MAX_VALUE, Math.max(0, gap));
        double a = accel;
        if (target < Double.MAX_VALUE) {
            double need = t.v * t.v / (2 * Math.max(target, 1e-3));
            if (need >= accel * 0.95) {
                a = -need;
            }
        }
        t.v = Math.min(line.speed(), Math.max(0, t.v + a * dt));
        double step = t.v * dt;
        if (t.stopFor != null && (step >= x - 0.02 || (t.v < 0.05 && x < 0.5))) { // 역에 닿음
            t.d = s.d();
            t.v = 0;
            t.stopFor = null;
            t.dwell = s.scheduledDwell() > 0 ? s.scheduledDwell() : line.dwell();
            t.at = s.id();
            for (Iterator<Map.Entry<Resident, Ride>> it = riders.entrySet().iterator(); it.hasNext();) {
                Map.Entry<Resident, Ride> e = it.next();
                if (e.getValue().train() == k && e.getValue().to().equals(s.id())) {
                    it.remove();
                    e.getKey().tramFree = true; // 내리는 자리로 옮겨짐: 이동 판정이 한 번 재지 않음 (14번 T4)
                    out.send(e.getKey(), Map.of("t", "tram.alight", "train", k));
                }
            }
            boardAt(k, t);
            return;
        }
        if (step > Math.max(0, gap)) { // 앞 열차에 붙지 않게
            step = Math.max(0, gap);
            t.v = step / dt;
        }
        t.d = wrap(t.d + step);
    }

    private void boardAt(int k, Train t) {
        for (Iterator<Map.Entry<Resident, Wait>> it = waiting.entrySet().iterator(); it.hasNext();) {
            Map.Entry<Resident, Wait> e = it.next();
            if (!e.getValue().from().equals(t.at)) {
                continue;
            }
            it.remove();
            riders.put(e.getKey(), new Ride(k, e.getValue().to()));
            trainPresence(e.getKey());
            t.dwell = Math.max(t.dwell, BOARD_HOLD);
            out.send(e.getKey(), Map.of("t", "tram.board", "train", k));
        }
    }

    Map<String, Object> state() {
        List<Object> tr = new ArrayList<>(trains.size());
        for (Train t : trains) {
            List<Object> row = new ArrayList<>(3);
            row.add(Math.round(t.d * 100) / 100.0);
            row.add(Math.round(t.v * 100) / 100.0);
            row.add(t.dwell > 0 ? t.at : null);
            tr.add(row);
        }
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("t", "tram");
        m.put("tr", tr);
        return m;
    }
}
