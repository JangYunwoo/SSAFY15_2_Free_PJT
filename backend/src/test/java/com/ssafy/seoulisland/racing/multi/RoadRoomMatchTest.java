package com.ssafy.seoulisland.racing.multi;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.UUID;

import org.junit.jupiter.api.Test;

/**
 * 서울섬 도로 레이스 "같이 달리기" 방 판정 (DB · 소켓 없이, shared/road-race-samples.json 의 실제 코스).
 * 출발 자리 · 체크포인트를 순서대로 · 마지막 체크포인트 = 결승 · 서버 순위 · 순간이동/코스 이탈 snap · 가로지르기 무효 · 시간 초과 DNF.
 */
class RoadRoomMatchTest {
    final UUID a = UUID.randomUUID(), b = UUID.randomUUID();

    KartRoomMatch started(String course, long now) {
        KartRoomMatch m = new KartRoomMatch("같이 달리기", "RANKED", course, 4, now);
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

    RoadRoomCourse course(KartRoomMatch m) {
        return (RoadRoomCourse) m.track;
    }

    /** 코스 샘플을 from → to 까지 speed(거리/초)로 따라가며 위치 보고 (lateral = 중심선 옆으로). 반환 = 마지막 시각. */
    long drive(KartRoomMatch m, UUID who, int from, int to, double speed, long t0, int[] seq, double lateral) {
        RoadRoomCourse c = course(m);
        KartRoomMatch.Racer r = m.players.get(who);
        long t = t0;
        double px = r.x, pz = r.z;
        for (int i = from; i <= to; i++) {
            double nx = -c.tz[i], nz = c.tx[i], x = c.x[i] + nx * lateral, z = c.z[i] + nz * lateral;
            t += Math.max(1, Math.round(Math.hypot(x - px, z - pz) / speed * 1000));
            assertThat(m.position(who, ++seq[0], x, z, 0, speed, t)).as("sample %d", i).isNull();
            px = x; pz = z;
        }
        // 결승 고리를 지나 조금 더 (코스 끝 뒤로 밀고 나감)
        int last = c.n - 1;
        double x = c.x[last] + c.tx[last] * 1.5, z = c.z[last] + c.tz[last] * 1.5;
        t += Math.round(1.5 / speed * 1000);
        m.position(who, ++seq[0], x, z, 0, speed, t);
        return t;
    }

    @Test
    void 모든_코스가_실려_있고_출발_자리는_출발점_뒤_두_줄() {
        assertThat(RoadRoomCourse.all().keySet()).containsExactly("cityhall", "gangnam", "hongdae", "riverside", "grandtour");
        for (RoadRoomCourse c : RoadRoomCourse.all().values()) {
            assertThat(c.gates()[c.gates().length - 1]).as(c.id()).isEqualTo(c.n - 1); // 마지막 체크포인트 = 결승 = 끝점
            assertThat(RoomCourse.get(c.id())).isSameAs(c);
            double[] s0 = c.gridPose(0), s1 = c.gridPose(1), s2 = c.gridPose(2);
            assertThat(Math.hypot(s0[0] - s1[0], s0[1] - s1[1])).isBetween(0.8, 1.0); // 옆 칸
            assertThat(Math.hypot(s0[0] - s2[0], s0[1] - s2[1])).isCloseTo(RoadRoomCourse.ROW, org.assertj.core.data.Offset.offset(1e-6)); // 뒷줄
        }
        assertThat(RoomCourse.get("rookie").loop()).isTrue();
        assertThat(RoomCourse.get("cityhall").loop()).isFalse();
    }

    @Test
    void 체크포인트를_순서대로_지나_결승하면_서버가_순위와_시간을_정한다() {
        long now = 1_000_000;
        KartRoomMatch m = started("cityhall", now);
        KartRoomMatch.Racer ra = m.players.get(a), rb = m.players.get(b);
        assertThat(ra.started).isTrue(); // 도로는 출발점에서 바로
        int[] sa = {0}, sb = {0};
        long t0 = m.startAt;
        long ta = drive(m, a, 1, course(m).n - 1, 8, t0, sa, 0);
        assertThat(ra.finished).isTrue();
        assertThat(ra.checkpoints).isEqualTo(course(m).gates().length);
        assertThat(ra.rank).isEqualTo(1);
        assertThat(ra.finishTime).isBetween((ta - t0) / 1000.0 - 1, (ta - t0) / 1000.0 + 0.01);
        drive(m, b, 1, course(m).n - 1, 6, t0, sb, 0.8); // 더 느리게 · 차선 옆으로
        assertThat(rb.finished).isTrue();
        assertThat(rb.rank).isEqualTo(2);
        m.tick(ta + 60_000);
        assertThat(m.phase).isEqualTo("finished");
        assertThat(m.view(a, ta).get("game")).isEqualTo("ROAD");
    }

    @Test
    void 서울_일주는_출발점으로_돌아와_결승한다() {
        long now = 5_000_000;
        KartRoomMatch m = started("grandtour", now);
        RoadRoomCourse c = course(m);
        assertThat(Math.hypot(c.x[c.n - 1] - c.x[0], c.z[c.n - 1] - c.z[0])).isLessThan(1); // 한 바퀴: 결승 = 출발점
        KartRoomMatch.Racer ra = m.players.get(a);
        int[] seq = {0};
        drive(m, a, 1, c.n - 1, 12, m.startAt, seq, 0);
        assertThat(ra.finished).isTrue();
        assertThat(ra.checkpoints).isEqualTo(c.gates().length);
        assertThat(ra.rank).isEqualTo(1);
    }

    @Test
    void 순간이동과_코스를_크게_벗어난_위치는_받지_않고_되돌린다() {
        long now = 2_000_000;
        KartRoomMatch m = started("riverside", now);
        RoadRoomCourse c = course(m);
        KartRoomMatch.Racer ra = m.players.get(a);
        int[] seq = {0};
        long t = drive(m, a, 1, 20, 8, m.startAt, seq, 0) - Math.round(1.5 / 8 * 1000);
        // 결승 근처로 순간이동 → snap, 체크포인트 그대로
        int before = ra.checkpoints;
        assertThat(m.position(a, ++seq[0], c.x[c.n - 2], c.z[c.n - 2], 0, 8, t + 100)).isNotNull();
        assertThat(ra.checkpoints).isEqualTo(before);
        // 코스 폭 2배(14) 넘게 옆으로 → snap
        int i = Math.min(c.n - 1, ra.index + 1);
        double nx = -c.tz[i], nz = c.tx[i];
        assertThat(m.position(a, ++seq[0], c.x[i] + nx * 15, c.z[i] + nz * 15, 0, 8, t + 3000)).isNotNull();
        // 코스 폭 안(5) 옆은 받음
        assertThat(m.position(a, ++seq[0], c.x[i] + nx * 5, c.z[i] + nz * 5, 0, 8, t + 4000)).isNull();
        // 최고 속도보다 빠르다고 보고 → snap
        assertThat(m.position(a, ++seq[0], c.x[i], c.z[i], 0, c.speedCap() + 5, t + 5000)).isNotNull();
    }

    @Test
    void 체크포인트를_건너뛰면_인정하지_않는다() {
        long now = 3_000_000;
        KartRoomMatch m = started("cityhall", now);
        RoadRoomCourse c = course(m);
        KartRoomMatch.Racer ra = m.players.get(a);
        int[] seq = {0};
        // 첫 체크포인트 바로 앞까지
        int g0 = c.gates()[0], g1 = c.gates()[1];
        long t = drive(m, a, 1, g0 - 2, 8, m.startAt, seq, 0) - Math.round(1.5 / 8 * 1000);
        assertThat(ra.checkpoints).isZero();
        // 코스 폭(7) 밖 · 되돌림 거리(14) 안으로 비켜서 첫 체크포인트 옆을 돌아 두 번째 체크포인트 뒤에서 코스로 들어옴
        //  → 첫 체크포인트 선(코스 폭 안)을 지나지 않았으니 둘 다 인정 안 함
        for (int i = g0 - 2; i <= g1 + 2; i++) {
            double nx = -c.tz[i], nz = c.tx[i];
            t += 300;
            assertThat(m.position(a, ++seq[0], c.x[i] + nx * 11, c.z[i] + nz * 11, 0, 8, t)).as("aside %d", i).isNull();
        }
        for (int i = g1 + 2; i <= Math.min(c.n - 2, g1 + 6); i++) { t += 300; m.position(a, ++seq[0], c.x[i], c.z[i], 0, 8, t); }
        assertThat(ra.checkpoints).isZero();
        assertThat(ra.nextGate).isZero();
    }

    @Test
    void 제한_시간이_지나면_남은_사람은_DNF() {
        long now = 4_000_000;
        KartRoomMatch m = started("gangnam", now);
        m.tick(m.startAt + m.track.durationMs() + 1);
        assertThat(m.players.get(a).dnf).isTrue();
        assertThat(m.players.get(b).dnf).isTrue();
        assertThat(m.phase).isEqualTo("finished");
        assertThat(m.track.durationMs()).isEqualTo(60_000 + RoadRoomCourse.EXTRA_MS);
    }
}
