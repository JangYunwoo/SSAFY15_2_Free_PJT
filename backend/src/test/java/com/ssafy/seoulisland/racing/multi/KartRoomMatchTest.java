package com.ssafy.seoulisland.racing.multi;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Test;

/** 18단계 방 판정 (DB · 소켓 없이): 준비 · 출발 · 서버 checkpoint/lap/순위 · snap · 역순 · 관전 · 재접속 · DNF · 호스트. */
class KartRoomMatchTest {
    final UUID a = UUID.randomUUID(), b = UUID.randomUUID(), c = UUID.randomUUID();

    KartRoomMatch started(long now) {
        KartRoomMatch m = new KartRoomMatch("테스트", "RANKED", "rookie", 4, now);
        m.join(a, "에이", 1, now);
        m.join(b, "비", 1, now);
        m.attach(a, "sa", now);
        m.attach(b, "sb", now);
        m.ready(a, true);
        m.ready(b, true);
        m.start(a, now);
        m.tick(now + KartRoomMatch.COUNTDOWN_MS);
        assertThat(m.phase).isEqualTo("racing");
        return m;
    }

    /** 중심선 샘플을 따라 speed(m/s) 로 laps 바퀴 + 조금 달리는 위치 보고. 반환 = 마지막 시각. */
    long drive(KartRoomMatch m, UUID who, double laps, double speed, long t0, int[] seq, double lateral) {
        KartRoomTrack tr = m.kart();
        KartRoomMatch.Racer r = m.players.get(who);
        int start = r.index;
        long t = t0;
        int steps = (int) Math.round(laps * tr.n) + (tr.n - start) + 3;
        double px = r.x, pz = r.z;
        for (int k = 1; k <= steps; k++) {
            int i = tr.wrap(start + k);
            double nx = -tr.tz[i], nz = tr.tx[i], x = tr.x[i] + nx * lateral, z = tr.z[i] + nz * lateral;
            t += Math.round(Math.hypot(x - px, z - pz) / speed * 1000);
            px = x; pz = z;
            assertThat(m.position(who, ++seq[0], x, z, Math.atan2(tr.tx[i], tr.tz[i]), speed, t)).as("legal step " + k).isNull();
            m.tick(t);
        }
        return t;
    }

    @Test
    void 서버가_체크포인트_바퀴_순위_완주를_판정한다() {
        long now = 1_000_000;
        KartRoomMatch m = started(now);
        long t = m.startAt;
        int[] sa = {0}, sb = {0};
        long ta = drive(m, a, 3, 15, t, sa, -1.4);
        assertThat(m.players.get(a).finished).isTrue();
        assertThat(m.players.get(a).lap).isEqualTo(3);
        assertThat(m.players.get(a).checkpoints).isEqualTo(24);
        assertThat(m.players.get(a).rank).isEqualTo(1);
        assertThat(m.phase).isEqualTo("racing"); // b 가 아직
        long tb = drive(m, b, 3, 12, t, sb, 1.4);
        assertThat(m.players.get(b).rank).isEqualTo(2);
        assertThat(m.players.get(b).finishTime).isGreaterThan(m.players.get(a).finishTime);
        m.tick(Math.max(ta, tb));
        assertThat(m.phase).isEqualTo("finished");
    }

    @Test
    void 속도가_NaN_이나_무한이면_snap_하고_저장하지_않는다() {
        KartRoomMatch m = started(5_000_000);
        KartRoomMatch.Racer r = m.players.get(a);
        double x0 = r.x, z0 = r.z;
        assertThat(m.position(a, 1, x0, z0, 0, Double.NaN, m.startAt + 100)).containsEntry("t", "snap");
        assertThat(m.position(a, 2, x0, z0, 0, Double.POSITIVE_INFINITY, m.startAt + 200)).containsEntry("t", "snap");
        assertThat(r.v).isZero();
    }

    @Test
    void 순간이동_벽밖_역순_메시지는_받지_않는다() {
        long now = 2_000_000;
        KartRoomMatch m = started(now);
        KartRoomMatch.Racer r = m.players.get(a);
        double x0 = r.x, z0 = r.z;
        // 0.1초 만에 100m → snap (마지막 자리로)
        Map<String, Object> snap = m.position(a, 1, x0 + 100, z0, 0, 10, m.startAt + 100);
        assertThat(snap).containsEntry("t", "snap").containsEntry("x", x0).containsEntry("z", z0);
        assertThat(r.snaps).isEqualTo(1);
        // 벽 밖 (중심선에서 20m) → snap
        int i = r.index;
        double far = 20;
        assertThat(m.position(a, 2, m.kart().x[i] - m.kart().tz[i] * far, m.kart().z[i] + m.kart().tx[i] * far, 0, 1, m.startAt + 5000)).isNotNull();
        // 정상 한 걸음 받고, 그보다 작은 seq(늦게 온 메시지)는 무시
        int j = m.kart().wrap(i + 2);
        assertThat(m.position(a, 5, m.kart().x[j], m.kart().z[j], 0, 5, m.startAt + 6000)).isNull();
        assertThat(r.x).isEqualTo(m.kart().x[j]);
        assertThat(m.position(a, 4, x0, z0, 0, 5, m.startAt + 6100)).isNull();
        assertThat(r.x).isEqualTo(m.kart().x[j]);
        // 비정상 속도 값
        assertThat(m.position(a, 6, m.kart().x[j], m.kart().z[j], 0, 99, m.startAt + 6200)).isNotNull();
    }

    @Test
    void 늦게_들어오면_관전_재접속_시간_지나면_DNF_시간_제한() {
        long now = 3_000_000;
        KartRoomMatch m = started(now);
        KartRoomMatch.Racer late = m.join(c, "씨", 1, m.startAt + 10);
        assertThat(late.spectator).isTrue();
        // b 연결 끊김: 20초 안에는 다시 붙을 수 있음
        m.detach(b, "sb", m.startAt + 1000);
        m.tick(m.startAt + 15_000);
        assertThat(m.players.get(b).dnf).isFalse();
        m.attach(b, "sb2", m.startAt + 15_000);
        m.detach(b, "sb2", m.startAt + 16_000);
        m.tick(m.startAt + 37_000);
        assertThat(m.players.get(b).dnf).isTrue();
        assertThatThrownBy(() -> m.attach(b, "sb3", m.startAt + 38_000)).hasMessageContaining("재접속");
        // 제한 시간: 남은 a 도 DNF → 끝
        m.tick(m.startAt + KartRoomMatch.DURATION_MS);
        assertThat(m.players.get(a).dnf).isTrue();
        assertThat(m.phase).isEqualTo("finished");
    }

    @Test
    void 대기_중_방장이_나가면_넘기고_경주_중_나가면_DNF_경주는_계속() {
        long now = 4_000_000;
        KartRoomMatch w = new KartRoomMatch("대기", "RANKED", "speed", 3, now);
        w.join(a, "에이", 1, now);
        w.join(b, "비", 1, now);
        assertThatThrownBy(() -> w.start(b, now)).hasMessageContaining("방장");
        assertThatThrownBy(() -> w.start(a, now)).hasMessageContaining("준비");
        w.leave(a, now);
        assertThat(w.host).isEqualTo(b);
        assertThat(w.racers()).hasSize(1);
        KartRoomMatch m = started(now);
        m.join(c, "씨", 1, m.startAt + 1); // 관전
        m.leave(a, m.startAt + 1000); // 방장이 경주 중 나감
        assertThat(m.players.get(a).dnf).isTrue();
        assertThat(m.phase).isEqualTo("racing");
        int[] sb = {0};
        drive(m, b, 3, 14, m.startAt, sb, 0);
        assertThat(m.players.get(b).finished).isTrue();
        m.tick(m.startAt + 200_000);
        assertThat(m.phase).isEqualTo("finished");
        assertThat(m.players.get(b).rank).isEqualTo(1);
    }

    @Test
    void 정원과_인원() {
        long now = 5_000_000;
        KartRoomMatch m = new KartRoomMatch("둘", "FRIENDLY", "rookie", 2, now);
        m.join(a, "에이", 1.1, now);
        m.join(b, "비", 0.95, now);
        assertThatThrownBy(() -> m.join(c, "씨", 1, now)).hasMessageContaining("가득");
        m.ready(a, true);
        assertThatThrownBy(() -> m.start(a, now)).hasMessageContaining("준비");
        // 친선전 배율만큼 최고 속도 허용이 다름
        assertThat(m.players.get(a).maxSpeed(m.track)).isGreaterThan(m.players.get(b).maxSpeed(m.track));
    }
}
