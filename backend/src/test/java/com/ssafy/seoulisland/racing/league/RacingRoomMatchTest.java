package com.ssafy.seoulisland.racing.league;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.racing.league.RacingLeagueData.Ref;

/** 5단계 멀티 방 판정 (DB · 소켓 없이): 출발 조건 · 서버 구간/랩/순위/완주 · 속도 상한 · 순간이동 snap · 구간 순서 · AI 자리 · 방장 나감. */
class RacingRoomMatchTest {
    static final String MAP = "seoul-cityhall-short";
    static final Map<String, Integer> BALANCED = Map.of("topSpeed", 40, "acceleration", 40, "cornering", 40, "braking", 40, "control", 40);
    final Ref ref = RacingLeagueData.resolve("silver", MAP, LocalDate.now(RacingLeagueService.KST));

    RacingRoomMatch room(String kind, int capacity, boolean aiFill, int laps) {
        return new RacingRoomMatch("ABCDEF", "테스트", kind, "silver", MAP, ref, laps, capacity, aiFill, 0);
    }

    @Test
    void scriptedCompanionAppearsAsReadyAutomaticDriver() {
        RacingRoomMatch m=room("ARCADE",4,false,1);UUID host=UUID.randomUUID(), nahyun=UUID.randomUUID();
        m.join(host,"발표자","kart-red","default",BALANCED,0);
        m.joinScriptedAgent(nahyun,"나현",0);
        assertThat(m.players.get(nahyun).bot).isTrue();
        assertThat(m.players.get(nahyun).ready).isTrue();
        assertThat(m.view(host,0).get("players").toString()).contains("나현");
        m.start(host,0);
        assertThat(m.grid()).extracting(x->x.nickname).contains("나현");
    }

    @Test
    void aWaitingRoomWithOnlyScriptedDriversLeftIsEmpty() {
        // 사람이 다 나가면 서버 선수도 내려 방이 빈다 (방장을 봇에게 넘기지 않음)
        RacingRoomMatch m=room("ARCADE",4,false,1);UUID host=UUID.randomUUID(), guest=UUID.randomUUID(), nahyun=UUID.randomUUID();
        m.join(host,"발표자","kart-red","default",BALANCED,0);
        m.joinScriptedAgent(nahyun,"나현",0);
        m.join(guest,"주현","kart-red","default",BALANCED,0);
        m.leave(host,1);
        assertThat(m.host).isEqualTo(guest);
        assertThat(m.players).containsKey(nahyun);
        m.leave(guest,2);
        assertThat(m.players).isEmpty();
        assertThat(m.host).isNull();
    }

    @Test
    void scriptedDriversDoNotHoldTheStartLights() {
        // 시연 · 동행 주민은 불러올 브라우저가 없다: 사람이 다 불러오면 바로 출발 신호 (예전엔 25초 LOAD_MS 를 다 기다림)
        RacingRoomMatch m=room("ARCADE",4,false,1);UUID host=UUID.randomUUID(), nahyun=UUID.randomUUID(), hyunmin=UUID.randomUUID();
        m.join(host,"발표자","kart-red","default",BALANCED,0);
        m.joinScriptedAgent(nahyun,"나현",0);
        m.joinScriptedAgent(hyunmin,"현민",0);
        m.start(host,0);
        assertThat(m.phase).isEqualTo("loading");
        m.loaded(host,1_000);
        assertThat(m.phase).isEqualTo("countdown");
        assertThat(m.startAt).isEqualTo(1_000 + 5_000);
        m.tick(m.startAt - 1);
        assertThat(m.phase).isEqualTo("countdown");
        m.tick(m.startAt);
        assertThat(m.phase).isEqualTo("racing");
        assertThat(m.players.get(nahyun).dnf).isFalse();
    }

    @Test
    void theRaceEndsWhenHumansAreDoneWithoutWaitingForScriptedDrivers() {
        RacingRoomMatch m=room("ARCADE",4,false,1);UUID host=UUID.randomUUID(), npc=UUID.randomUUID();
        m.join(host,"발표자","kart-red","default",BALANCED,0);
        m.joinScriptedAgent(npc,"다영",0);
        m.start(host,0);
        m.loaded(host,10);
        m.tick(m.startAt);
        assertThat(m.phase).isEqualTo("racing");
        // 방장(사람)이 나가면 서버가 대신 달리던 시연 선수를 기다리지 않고 끝난다
        m.leave(host,m.startAt+100);
        assertThat(m.players.get(npc).dnf).isTrue();
        assertThat(m.phase).isEqualTo("finished");
    }

    @org.junit.jupiter.api.Test
    void hostChangesMapOnlyWhileWaitingAndOthersMustReady() {
        RacingRoomMatch m = room("FRIENDLY", 4, false, 3);
        UUID host = UUID.randomUUID(), guest = UUID.randomUUID();
        m.join(host, "host", "kart-red", "default", BALANCED, 0);
        m.join(guest, "guest", "kart-red", "default", BALANCED, 0);
        m.ready(guest, true);
        String other = "seoul-namsan";
        Ref otherRef = RacingLeagueData.resolve("silver", other, LocalDate.now(RacingLeagueService.KST));
        assertThatThrownBy(() -> m.setMap(guest, other, otherRef)).isInstanceOf(IllegalArgumentException.class); // 방장만
        int v = m.rosterVersion;
        m.setMap(host, other, otherRef);
        assertThat(m.mapId).isEqualTo(other);
        assertThat(m.ref).isSameAs(otherRef);
        assertThat(m.players.get(guest).ready).isFalse(); // 바뀐 맵을 보고 다시 준비
        assertThat(m.rosterVersion).isGreaterThan(v); // 모두에게 방 보기 다시
        m.ready(guest, true);
        m.start(host, 0);
        assertThatThrownBy(() -> m.setMap(host, MAP, ref)).isInstanceOf(IllegalArgumentException.class); // 출발 뒤에는 못 바꿈
    }

    /** 사람 n 명 참가 · 준비 · 출발 · 불러오기 · 초록불까지. */
    List<UUID> started(RacingRoomMatch m, int n) {
        List<UUID> ids = new ArrayList<>();
        for (int i = 0; i < n; i++) {
            UUID id = UUID.randomUUID();
            ids.add(id);
            m.join(id, "p" + i, "kart-red", "default", BALANCED, 0);
            m.attach(id, "s" + i, 0);
            m.ready(id, true);
        }
        m.start(ids.get(0), 0);
        assertThat(m.phase).isEqualTo("loading");
        for (UUID id : ids) m.loaded(id, 10);
        assertThat(m.phase).isEqualTo("countdown");
        m.tick(m.startAt);
        assertThat(m.phase).isEqualTo("racing");
        return ids;
    }

    record Report(long t, UUID who, int slot, double x, double z, double vx, double vz) {
    }

    /** 구간 시작점을 차례로 이어 (구간마다 기준 구간 × pace 초) 20Hz 로 달리는 보고. skip = 건너뛸 구간 시작점 번호(-1 = 없음). */
    List<Report> drive(UUID who, int slot, long start, double pace, int laps, int skip) {
        List<Report> out = new ArrayList<>();
        int sectors = ref.sectors();
        long t = start;
        double[] from = ref.checkpoints().get(0);
        out.add(new Report(t + 1, who, slot, from[0], from[1], 0, 0));
        double carry = 0;
        for (int s = 0; s < laps * sectors; s++) {
            int next = (s + 1) % sectors;
            double dur = ref.sectorMin().get(s % sectors).doubleValue() * pace + carry;
            carry = 0;
            if (next == skip) { carry = dur; continue; }
            double[] to = ref.checkpoints().get(next);
            int steps = (int) Math.ceil(dur / 0.05);
            double vx = (to[0] - from[0]) / dur, vz = (to[1] - from[1]) / dur;
            for (int k = 1; k <= steps; k++) {
                double f = (double) k / steps;
                out.add(new Report(t + Math.round(dur * 1000 * f), who, slot, from[0] + (to[0] - from[0]) * f, from[1] + (to[1] - from[1]) * f, vx, vz));
            }
            t += Math.round(dur * 1000);
            from = to;
        }
        return out;
    }

    /** 여러 차 보고를 시간 순으로 섞어 넣는다 (sender = 보내는 브라우저). 받지 않은 보고 수. */
    int feed(RacingRoomMatch m, Map<Integer, UUID> sender, List<Report> reports) {
        reports.sort(Comparator.comparingLong(Report::t));
        Map<Integer, Integer> seq = new java.util.HashMap<>();
        int snaps = 0;
        for (Report r : reports) {
            int s = seq.merge(r.slot(), 1, Integer::sum);
            var snap = m.position(sender.get(r.slot()), r.slot(), s, new double[] { r.x(), 0, r.z() }, new double[] { 0, 0, 0, 1 },
                    new double[] { r.vx(), 0, r.vz() }, 0, r.t());
            if (snap != null) snaps++;
            m.tick(r.t());
        }
        return snaps;
    }

    @Test
    void 서버가_구간_랩_순위_완주를_판정한다() {
        RacingRoomMatch m = room("RANKED", 8, false, 3);
        List<UUID> ids = started(m, 4);
        double[] pace = { 1.15, 1.05, 1.3, 1.1 }; // 순위: 1(1.05) · 3(1.1) · 0(1.15) · 2(1.3)
        List<Report> all = new ArrayList<>();
        Map<Integer, UUID> sender = new java.util.HashMap<>();
        for (int i = 0; i < 4; i++) {
            all.addAll(drive(ids.get(i), i, m.startAt, pace[i], 3, -1));
            sender.put(i, ids.get(i));
        }
        assertThat(feed(m, sender, all)).isZero();
        assertThat(m.phase).isEqualTo("finished");
        var r1 = m.players.get(ids.get(1));
        assertThat(r1.finished).isTrue();
        assertThat(r1.splits).hasSize(24);
        assertThat(r1.rank).isEqualTo(1);
        assertThat(m.players.get(ids.get(3)).rank).isEqualTo(2);
        assertThat(m.players.get(ids.get(0)).rank).isEqualTo(3);
        assertThat(m.players.get(ids.get(2)).rank).isEqualTo(4);
        // 완주 시간 = 서버 시계 (기준 구간 합 × 3 × pace, 반경 안에 들면 세므로 조금 이르게)
        double lap = ref.sectorMin().stream().mapToDouble(x -> x.doubleValue()).sum();
        assertThat(r1.finishTime).isBetween(lap * 3 * 1.05 - 3, lap * 3 * 1.05 + 0.1);
        assertThat(RacingRoomService.lapTimes(m, r1)).hasSize(3);
    }

    /** 결승 뒤 위치도 받아 방에 보냄 (판정 · 순위는 그대로): 결승선 판정 반경(25 m) 앞에 선 차로 남아 뒤차를 막던 것. */
    @Test
    void 결승_뒤에도_위치를_받아_다른_화면에서_멈춘_차가_되지_않는다() {
        RacingRoomMatch m = room("FRIENDLY", 8, false, 1);
        List<UUID> ids = started(m, 2);
        List<Report> all = new ArrayList<>(drive(ids.get(0), 0, m.startAt, 1.0, 1, -1));
        all.addAll(drive(ids.get(1), 1, m.startAt, 1.4, 1, -1));
        Map<Integer, UUID> sender = new java.util.HashMap<>(Map.of(0, ids.get(0), 1, ids.get(1)));
        assertThat(feed(m, sender, all)).isZero();
        var a = m.players.get(ids.get(0));
        assertThat(a.finished).isTrue();
        assertThat(m.phase).isEqualTo("finished"); // 둘 다 들어옴 (빠른 차가 결승 뒤에도 보냄)
        double rank = a.rank, time = a.finishTime;
        // 결승 뒤 보낸 위치 → 방 위치 묶음에 그대로, 순위 · 시간은 그대로
        RacingRoomMatch m2 = room("FRIENDLY", 8, false, 1);
        List<UUID> ids2 = started(m2, 2);
        List<Report> fast = drive(ids2.get(0), 0, m2.startAt, 1.0, 1, -1);
        feed(m2, Map.of(0, ids2.get(0)), new ArrayList<>(fast));
        var a2 = m2.players.get(ids2.get(0));
        assertThat(a2.finished).isTrue();
        Report last = fast.get(fast.size() - 1);
        long t = last.t() + 50;
        assertThat(m2.position(ids2.get(0), 0, 100_000, new double[] { last.x() + 1, 0, last.z() }, new double[] { 0, 0, 0, 1 }, new double[] { 10, 0, 0 }, 0, t)).isNull();
        double[] state = m2.states().stream().filter(x -> x[0] == 0).findFirst().orElseThrow();
        assertThat(state[1]).isEqualTo(last.x() + 1);
        assertThat(state[12]).isEqualTo(t);
        assertThat(a2.finished).isTrue();
        assertThat(rank).isEqualTo(1);
        assertThat(time).isPositive();
    }

    @Test
    void 속도_상한과_순간이동은_받지_않고_되돌린다() {
        RacingRoomMatch m = room("FRIENDLY", 2, false, 1);
        List<UUID> ids = started(m, 2);
        UUID a = ids.get(0);
        double[] cp = ref.checkpoints().get(0);
        long t = m.startAt + 100;
        assertThat(m.position(a, 0, 1, new double[] { cp[0], 0, cp[1] }, new double[] { 0, 0, 0, 1 }, new double[] { 0, 0, 0 }, 0, t)).isNull();
        // 0.1초 만에 400 m = 순간이동
        var snap = m.position(a, 0, 2, new double[] { cp[0] + 400, 0, cp[1] }, new double[] { 0, 0, 0, 1 }, new double[] { 20, 0, 0 }, 0, t + 100);
        assertThat(snap).isNotNull().containsEntry("t", "snap");
        assertThat(m.players.get(a).x).isEqualTo(cp[0]);
        // 속도 보고가 상한(실버 ≈ 35 m/s) 넘음
        assertThat(m.position(a, 0, 3, new double[] { cp[0] + 1, 0, cp[1] }, new double[] { 0, 0, 0, 1 }, new double[] { 60, 0, 0 }, 0, t + 200)).isNotNull();
        // NaN
        assertThat(m.position(a, 0, 4, new double[] { Double.NaN, 0, 0 }, new double[] { 0, 0, 0, 1 }, new double[] { 0, 0, 0 }, 0, t + 300)).isNotNull();
        // 역순 seq 는 그냥 버림
        assertThat(m.position(a, 0, 2, new double[] { cp[0] + 1, 0, cp[1] }, new double[] { 0, 0, 0, 1 }, new double[] { 1, 0, 0 }, 0, t + 400)).isNull();
        assertThat(m.players.get(a).snaps).isEqualTo(3);
        // 첫 위치가 출발선에서 먼 차도 되돌림
        UUID b = ids.get(1);
        assertThat(m.position(b, 1, 1, new double[] { cp[0] + 900, 0, cp[1] }, new double[] { 0, 0, 0, 1 }, new double[] { 0, 0, 0 }, 0, t)).isNotNull();
        // 남의 자리 보고는 무시
        assertThat(m.position(b, 0, 99, new double[] { cp[0] + 2, 0, cp[1] }, new double[] { 0, 0, 0, 1 }, new double[] { 1, 0, 0 }, 0, t + 500)).isNull();
        assertThat(m.players.get(a).lastSeq).isEqualTo(4);
    }

    @Test
    void 구간_시작점을_건너뛰면_그_뒤_구간을_세지_않는다() {
        RacingRoomMatch m = room("FRIENDLY", 2, false, 1);
        List<UUID> ids = started(m, 2);
        Map<Integer, UUID> sender = Map.of(0, ids.get(0));
        feed(m, sender, drive(ids.get(0), 0, m.startAt, 1.2, 1, 3)); // 3번 시작점을 건너뜀
        var r = m.players.get(ids.get(0));
        assertThat(r.splits).hasSizeLessThan(ref.sectors());
        assertThat(r.finished).isFalse();
    }

    @Test
    void 출발_조건과_방_규칙() {
        RacingRoomMatch ranked = room("RANKED", 8, false, 3);
        UUID a = UUID.randomUUID(), b = UUID.randomUUID();
        ranked.join(a, "a", "kart-red", "default", BALANCED, 0);
        ranked.join(b, "b", "kart-red", "default", BALANCED, 0);
        ranked.ready(b, true);
        assertThatThrownBy(() -> ranked.start(a, 0)).hasMessageContaining("4명");
        assertThatThrownBy(() -> ranked.start(b, 0)).hasMessageContaining("방장");

        RacingRoomMatch small = room("FRIENDLY", 2, false, 1);
        small.join(a, "a", "kart-red", "default", BALANCED, 0);
        small.join(b, "b", "kart-red", "default", BALANCED, 0);
        assertThatThrownBy(() -> small.join(UUID.randomUUID(), "c", "kart-red", "default", BALANCED, 0)).hasMessageContaining("가득");
        assertThatThrownBy(() -> small.start(a, 0)).hasMessageContaining("준비");
        small.leave(a, 0);
        assertThat(small.host).isEqualTo(b); // 방장 넘김
        assertThat(small.players.get(b).slot).isZero();
    }

    @Test
    void 친선방_AI_는_방장_브라우저가_보내고_방장이_나가면_미완주() {
        RacingRoomMatch m = room("FRIENDLY", 4, true, 1);
        List<UUID> ids = started(m, 2);
        assertThat(m.ai).hasSize(2);
        assertThat(m.grid()).extracting(r -> r.slot).containsExactly(0, 1, 2, 3);
        double[] cp = ref.checkpoints().get(0);
        // 방장이 아닌 사람은 AI 자리를 못 보냄
        m.position(ids.get(1), 2, 1, new double[] { cp[0], 0, cp[1] }, new double[] { 0, 0, 0, 1 }, new double[] { 0, 0, 0 }, 0, m.startAt + 50);
        assertThat(m.ai.get(0).placed).isFalse();
        m.position(ids.get(0), 2, 1, new double[] { cp[0], 0, cp[1] }, new double[] { 0, 0, 0, 1 }, new double[] { 0, 0, 0 }, 0, m.startAt + 50);
        assertThat(m.ai.get(0).placed).isTrue();
        assertThat(m.states()).hasSize(1);
        m.leave(ids.get(0), m.startAt + 100);
        assertThat(m.ai).allMatch(r -> r.dnf);
        assertThat(m.players.get(ids.get(0)).dnf).isTrue();
        m.leave(ids.get(1), m.startAt + 200);
        assertThat(m.phase).isEqualTo("finished");
    }

    @Test
    void 연결이_끊기고_재접속_시간이_지나면_미완주() {
        RacingRoomMatch m = room("FRIENDLY", 2, false, 1);
        List<UUID> ids = started(m, 2);
        m.detach(ids.get(1), "s1", m.startAt);
        m.tick(m.startAt + RacingRoomMatch.RECONNECT_MS + 1);
        assertThat(m.players.get(ids.get(1)).dnf).isTrue();
        assertThat(m.players.get(ids.get(0)).dnf).isFalse();
    }

    @Test
    void 속도_상한은_티어와_최고속도_스탯을_따른다() {
        double silver = RacingRoomMatch.speedCap("silver", BALANCED), diamond = RacingRoomMatch.speedCap("diamond", BALANCED);
        assertThat(silver).isBetween(36.0, 48.0); // Z 카트 110 km/h (2026-11-22, 예전 90)
        assertThat(diamond).isGreaterThan(120);
        Map<String, Integer> fast = Map.of("topSpeed", 60, "acceleration", 40, "cornering", 35, "braking", 35, "control", 30);
        assertThat(RacingRoomMatch.speedCap("diamond", fast)).isGreaterThan(diamond);
    }

    /** 8명 방 부하 (대략): 3랩 동안 20Hz 위치 판정 + 20Hz 위치 묶음 직렬화를 한 스레드로. */
    @Test
    void 여덟명_방_한_판_부하() {
        RacingRoomMatch m = room("RANKED", 8, false, 3);
        List<UUID> ids = started(m, 8);
        List<Report> all = new ArrayList<>();
        Map<Integer, UUID> sender = new java.util.HashMap<>();
        for (int i = 0; i < 8; i++) {
            all.addAll(drive(ids.get(i), i, m.startAt, 1.05 + i * 0.03, 3, -1));
            sender.put(i, ids.get(i));
        }
        var mapper = tools.jackson.databind.json.JsonMapper.builder().build();
        long t0 = System.nanoTime();
        assertThat(feed(m, sender, all)).isZero();
        long judged = System.nanoTime() - t0;
        int frames = (int) ((m.finishedAt - m.startAt) / 50);
        long bytes = 0;
        t0 = System.nanoTime();
        for (int k = 0; k < frames; k++) bytes += mapper.writeValueAsString(Map.of("t", "s", "time", k, "cars", m.states())).length();
        long serialized = System.nanoTime() - t0;
        System.out.printf("racing room load: %d reports judged in %.1f ms (%.2f us each), %d state frames %.1f ms, %.1f KB/s per client%n",
                all.size(), judged / 1e6, judged / 1e3 / all.size(), frames, serialized / 1e6, bytes / (double) frames * 20 / 1024);
        assertThat(m.phase).isEqualTo("finished");
        assertThat(judged / 1e6).isLessThan(5_000);
    }
}
