package com.ssafy.seoulisland.island;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import org.springframework.web.socket.WebSocketSession;

import tools.jackson.databind.json.JsonMapper;

class IslandTramTest {

    static final double DT = 0.1;
    final JsonMapper mapper = JsonMapper.builder().build();
    final IslandTram.Line line = IslandTram.Line.load(mapper);
    final List<Object[]> sent = new ArrayList<>(); // [받는 사람, 메시지]
    int broadcasts;
    final IslandTram tram = new IslandTram(line, new IslandTram.Out() {
        @Override public void send(Resident to, Map<String, Object> msg) { sent.add(new Object[] {to, msg}); }
        @Override public void broadcast(Map<String, Object> msg) { broadcasts++; }
    });

    static Resident resident() {
        return new Resident(Mockito.mock(WebSocketSession.class), null, null);
    }

    void waitAt(Resident r, String from, String to) {
        tram.wait(r, mapper.valueToTree(Map.of("t", "tram.wait", "from", from, "to", to)));
    }

    /** secs 동안 돌리며 열차가 새로 선 역을 차례로 */
    List<String> run(double secs) {
        List<String> seen = new ArrayList<>();
        String[] was = new String[tram.trains.size()];
        for (double t = 0; t < secs; t += DT) {
            tram.tick(DT);
            for (int k = 0; k < tram.trains.size(); k++) {
                IslandTram.Train tr = tram.trains.get(k);
                String at = tr.dwell > 0 ? tr.at : null;
                if (at != null && !at.equals(was[k])) {
                    seen.add(at);
                }
                was[k] = at;
            }
        }
        return seen;
    }

    @SuppressWarnings("unchecked")
    List<String> types(Resident r) {
        return sent.stream().filter(e -> e[0] == r).map(e -> (String) ((Map<String, Object>) e[1]).get("t")).toList();
    }

    @Test
    @DisplayName("involved: 기다리는 동안 · 타고 있는 동안만 참, 취소 · 내림 · 떠남이면 거짓")
    void 기다리거나_탄_사람() {
        Resident me = resident();
        Resident other = resident();
        assertThat(tram.involved(me)).isFalse();
        waitAt(me, "cityhall", "gangnam");
        assertThat(tram.involved(me)).isTrue();
        assertThat(tram.involved(other)).isFalse();
        tram.cancel(me);
        assertThat(tram.involved(me)).isFalse();
        waitAt(me, "cityhall", "gangnam");
        run(600);
        assertThat(types(me)).contains("tram.board", "tram.alight");
        assertThat(tram.involved(me)).isFalse();
        waitAt(other, "cityhall", "gangnam");
        tram.gone(other);
        assertThat(tram.involved(other)).isFalse();
    }

    @Test
    @DisplayName("shared/tram-line.json: 역 7곳")
    void 노선() {
        assertThat(line.stations()).extracting(IslandTram.Station::id).contains("hongdae").hasSize(7);
    }

    @Test
    @DisplayName("승객이 없어도 시청역에는 10초 정차하고 다른 역은 지나감")
    void 빈_열차는_시청역에_섬() {
        IslandTram.Station cityhall = line.stations().stream().filter(s -> s.id().equals("cityhall")).findFirst().orElseThrow();
        assertThat(cityhall.scheduledDwell()).isEqualTo(10);
        IslandTram.Train train = tram.trains.get(0);
        for (int tick = 0; tick < 3000 && !"cityhall".equals(train.at); tick++) tram.tick(DT);
        assertThat(train.at).isEqualTo("cityhall");
        assertThat(train.d).isEqualTo(cityhall.d());
        assertThat(train.v).isZero();
        for (int tick = 0; tick < 99; tick++) tram.tick(DT);
        assertThat(train.at).isEqualTo("cityhall");
        assertThat(train.d).isEqualTo(cityhall.d());
        for (int tick = 0; tick < 3; tick++) tram.tick(DT);
        assertThat(train.at).isNull();
        tram.tick(DT);
        assertThat(train.d).isGreaterThan(cityhall.d());
        int before = broadcasts;
        assertThat(run(300)).containsOnly("cityhall");
        assertThat(broadcasts - before).isBetween(1490, 1510);
    }

    @Test
    void 탑승은_즉시_열차_장소로_알리고_이동_중_늦은_일반맵_자세를_보정한다() {
        Resident r = resident();
        waitAt(r, "cityhall", "gangnam");
        assertThat(r.place).isEqualTo("world");
        for (int i = 0; i < 3000 && !tram.riding(r); i++) tram.tick(DT);
        assertThat(tram.riding(r)).isTrue();
        assertThat(r.place).isEqualTo("train");
        assertThat(r.dirty).isTrue();
        r.place = "world"; r.dirty = false;
        tram.tick(DT);
        assertThat(r.place).isEqualTo("train");
        assertThat(r.dirty).isTrue();
        r.dirty = false;
        tram.tick(DT);
        assertThat(r.dirty).isFalse();
        run(200);
        assertThat(tram.riding(r)).isFalse();
        // 하차 연출 동안은 train 유지, 클라이언트가 출구에 도착해 world를 보내면 더 이상 덮어쓰지 않음.
        r.place = "world"; r.dirty = false;
        tram.tick(DT);
        assertThat(r.place).isEqualTo("world");
        assertThat(r.dirty).isFalse();
    }

    @Test
    void 재접속_탑승도_열차로_복구하고_잘못된_열차는_장소를_바꾸지_않는다() {
        Resident valid = resident(), invalid = resident();
        tram.ride(valid, mapper.valueToTree(Map.of("train", 0, "to", "gangnam")));
        assertThat(valid.place).isEqualTo("train");
        tram.ride(invalid, mapper.valueToTree(Map.of("train", -1, "to", "gangnam")));
        assertThat(invalid.place).isEqualTo("world");
        tram.gone(valid);
        valid.place = "world";
        tram.tick(DT);
        assertThat(valid.place).isEqualTo("world");
    }

    @Test
    @DisplayName("기다리는 역에 서서 태우고, 지나는 역은 그냥 지나, 목적지에 서서 내려 줌")
    void 타고_내림() {
        Resident me = resident();
        waitAt(me, "cityhall", "gangnam");
        List<String> stopped = run(200);
        assertThat(stopped.get(0)).isEqualTo("cityhall");
        assertThat(stopped.stream().filter(station -> !station.equals("cityhall"))).containsExactly("gangnam");
        assertThat(types(me)).containsExactly("tram.board", "tram.alight");
    }

    @Test
    @DisplayName("기다리기를 그만두거나 섬을 떠나면 서지 않음 · 없는 역 · 같은 역은 무시")
    void 그만둠() {
        Resident a = resident(), b = resident(), c = resident();
        waitAt(a, "sadang", "jamsil");
        tram.cancel(a);
        waitAt(b, "sindorim", "cityhall");
        tram.gone(b);
        waitAt(c, "nowhere", "cityhall");
        waitAt(c, "cityhall", "cityhall");
        assertThat(run(200)).containsOnly("cityhall");
    }

    @Test
    @DisplayName("여럿이 아무 때나 타고 내려도 열차끼리 minGap 안으로 붙지 않고, 모두 목적지에 내림")
    void 여럿() {
        Random rnd = new Random(3);
        List<String> ids = line.stations().stream().map(IslandTram.Station::id).toList();
        Set<Resident> asked = new HashSet<>();
        for (double t = 0; t < 1200; t += DT) {
            if (t < 900 && rnd.nextDouble() < 0.02) {
                String a = ids.get(rnd.nextInt(ids.size())), b = ids.get(rnd.nextInt(ids.size()));
                if (!a.equals(b)) {
                    Resident r = resident();
                    waitAt(r, a, b);
                    asked.add(r);
                }
            }
            tram.tick(DT);
            for (int k = 0; k < tram.trains.size(); k++) {
                assertThat(tram.gapAhead(k)).as("열차 %d", k).isGreaterThanOrEqualTo(line.minGap() - 0.05);
            }
        }
        assertThat(asked).hasSizeGreaterThan(100);
        for (Resident r : asked) {
            assertThat(types(r)).as("모두 타고 내림").containsExactly("tram.board", "tram.alight");
        }
    }
}
