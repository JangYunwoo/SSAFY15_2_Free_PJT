package com.ssafy.seoulisland.island;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

import java.nio.ByteBuffer;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Random;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 바이너리 v2 코덱 (S6, 설계 B-2 · B-3): 왕복 · 양자화 오차 · 칸 빼기 · move 검사. 프론트 netWire.test.js 와 같은 견본 바이트를 쓴다 */
class IslandWireTest {

    /** 프론트 tests/netWire.test.js 와 같은 견본 (짧은 번호 3, x 12.34 · y 1 · z −5.5 · yaw 1 · walk · 장소 바뀜) */
    static final String GOLDEN = "0100032f0269feed242901";

    static Resident resident(double x, double y, double z, double yaw, String anim) {
        Resident r = new Resident(org.mockito.Mockito.mock(org.springframework.web.socket.WebSocketSession.class), null, null);
        r.x = x;
        r.y = y;
        r.z = z;
        r.yaw = yaw;
        r.anim = anim;
        return r;
    }

    static double angleDiff(double a, double b) {
        double d = (a - b) % (Math.PI * 2);
        if (d > Math.PI) {
            d -= Math.PI * 2;
        }
        if (d < -Math.PI) {
            d += Math.PI * 2;
        }
        return Math.abs(d);
    }

    @Test
    @DisplayName("견본 바이트가 프론트와 같다")
    void 견본() {
        IslandWire.Buf b = new IslandWire.Buf();
        IslandWire.begin(b);
        IslandWire.record(b, 3, IslandWire.Pose.of(resident(12.34, 1, -5.5, 1, "walk")), null, false, true);
        assertThat(HexFormat.of().formatHex(b.copy())).isEqualTo(GOLDEN);
    }

    @Test
    @DisplayName("무작위 자세 왕복: x·z 오차 ≤ 0.01m, y ≤ 0.125m(범위 밖은 0.005m), yaw ≤ 0.71°, 차도 같음")
    void 왕복_오차() {
        Random rnd = new Random(6);
        Map<Integer, IslandWire.Pose> table = new HashMap<>();
        for (int i = 0; i < 20_000; i++) {
            double x = rnd.nextDouble() * 1300 - 650, z = rnd.nextDouble() * 1300 - 650;
            double y = i % 10 == 0 ? rnd.nextDouble() * 300 - 150 : rnd.nextDouble() * 60 - 8;
            double yaw = rnd.nextDouble() * 40 - 20; // 몇 바퀴 돈 값도
            Resident r = resident(x, y, z, yaw, IslandWire.ANIMS.get(i % 5));
            r.carOn = i % 3 == 0;
            r.carX = rnd.nextDouble() * 1300 - 650;
            r.carZ = rnd.nextDouble() * 1300 - 650;
            r.carHeading = rnd.nextDouble() * 12 - 6;
            r.carDriving = i % 2 == 0;
            IslandWire.Buf b = new IslandWire.Buf();
            IslandWire.begin(b);
            IslandWire.record(b, i % 65535 + 1, IslandWire.Pose.of(r), null, i % 4 == 0, false);
            List<IslandWire.Decoded> got = IslandWire.decode(b.copy(), table);
            assertThat(got).hasSize(1);
            Map<String, Object> v = got.get(0).pose().view();
            assertThat((double) v.get("x")).isCloseTo(x, within(0.01 + 1e-9));
            assertThat((double) v.get("z")).isCloseTo(z, within(0.01 + 1e-9));
            boolean coarse = y >= -8 - 0.125 && y < 55.625;
            assertThat((double) v.get("y")).isCloseTo(y, within(coarse ? 0.125 + 1e-9 : 0.005 + 1e-9));
            assertThat(Math.toDegrees(angleDiff((double) v.get("yaw"), yaw))).isLessThanOrEqualTo(0.71);
            assertThat(v.get("a")).isEqualTo(r.anim);
            assertThat(got.get(0).mid()).isEqualTo(i % 4 == 0);
            if (r.carOn) {
                @SuppressWarnings("unchecked")
                Map<String, Object> c = (Map<String, Object>) v.get("car");
                assertThat((double) c.get("x")).isCloseTo(r.carX, within(0.01 + 1e-9));
                assertThat((double) c.get("z")).isCloseTo(r.carZ, within(0.01 + 1e-9));
                assertThat(Math.toDegrees(angleDiff((double) c.get("h"), r.carHeading))).isLessThanOrEqualTo(0.71);
                assertThat(c.get("d")).isEqualTo(r.carDriving);
            } else {
                assertThat(v.get("car")).isNull();
            }
        }
    }

    @Test
    @DisplayName("벤치에 앉음(bench) · 바다 낚시(fish) move 를 받아들인다 (예전엔 버려져 남들 눈에 그냥 서 있었음)")
    void 벤치_낚시_자세() {
        for (String a : List.of("bench", "fish", "study")) {
            IslandWire.Move mv = IslandWire.readMove(ByteBuffer.wrap(IslandWire.move(1, 0, 2, 0, a, null, false)));
            assertThat(mv).isNotNull();
            assertThat(mv.anim()).isEqualTo(a);
        }
        assertThat(IslandWire.ANIMS).as("상태 바이트 3비트").hasSizeLessThanOrEqualTo(IslandWire.S_ANIM + 1);
        assertThat(IslandWire.ANIMS).endsWith("study");
    }

    @Test
    @DisplayName("섬 밖 좌표(±655m 넘음)는 끝값으로 자르고, y 가 높으면 255 + 0.01m 칸")
    void 범위_밖() {
        IslandWire.Pose p = IslandWire.Pose.of(resident(900, 120, -900, 0, "idle"));
        assertThat(p.x()).isEqualTo(32767);
        assertThat(p.z()).isEqualTo(-32767);
        assertThat(p.y()).isEqualTo(IslandWire.Y_OUT);
        assertThat(p.view().get("y")).isEqualTo(120.0);
        assertThat(IslandWire.Pose.of(resident(0, -8.2, 0, 0, "idle")).y()).as("기준 아래도 범위 밖").isEqualTo(IslandWire.Y_OUT);
        assertThat(IslandWire.Pose.of(resident(0, Double.NaN, 0, Double.NaN, "?")).view().get("a")).isEqualTo("idle");
    }

    @Test
    @DisplayName("같은 칸은 뺀다: 걷기만 바뀌면 x·z 5B + 머리 3B, 그대로면 아무것도 안 씀")
    void 바뀐_칸만() {
        Resident r = resident(10, 0, 10, 0, "walk");
        IslandWire.Pose first = IslandWire.Pose.of(r);
        IslandWire.Buf b = new IslandWire.Buf();
        IslandWire.begin(b);
        assertThat(IslandWire.record(b, 1, first, first, false, false)).as("같으면 안 씀").isFalse();
        assertThat(b.n).isEqualTo(1);
        r.x += 0.3;
        IslandWire.Pose moved = IslandWire.Pose.of(r);
        assertThat(IslandWire.record(b, 1, moved, first, false, false)).isTrue();
        assertThat(b.n - 1).as("u16 번호 + u8 표시 + x·z").isEqualTo(3 + 4);
        Map<Integer, IslandWire.Pose> table = new HashMap<>(Map.of(1, first));
        IslandWire.Pose got = IslandWire.decode(b.copy(), table).get(0).pose();
        assertThat(got).isEqualTo(moved);
        // 차를 내리면(상태만 바뀜) 차 칸 없이 상태만
        r.carOn = true;
        r.carX = 3;
        IslandWire.Pose withCar = IslandWire.Pose.of(r);
        r.carOn = false;
        IslandWire.Pose off = IslandWire.Pose.of(r);
        IslandWire.begin(b);
        IslandWire.record(b, 1, off, withCar, true, false);
        assertThat(b.n - 1).isEqualTo(3 + 1);
        table.put(1, withCar);
        IslandWire.Decoded d = IslandWire.decode(b.copy(), table).get(0);
        assertThat(d.pose().carOn()).isFalse();
        assertThat(d.mid()).isTrue();
    }

    @Test
    @DisplayName("move: 9B · 차 14B 왕복, 길이 · 종류 · 비트 · 동작 번호가 틀리면 무시")
    void move() {
        byte[] m = IslandWire.move(-197.5, 3.21, 188.9, -2.5, "run", null, false);
        assertThat(m).hasSize(9);
        IslandWire.Move mv = IslandWire.readMove(ByteBuffer.wrap(m));
        assertThat(mv.x()).isCloseTo(-197.5, within(0.01));
        assertThat(mv.y()).isCloseTo(3.21, within(0.005));
        assertThat(mv.z()).isCloseTo(188.9, within(0.01));
        assertThat(angleDiff(mv.yaw(), -2.5)).isLessThan(Math.toRadians(0.71));
        assertThat(mv.anim()).isEqualTo("run");
        assertThat(mv.carOn()).isFalse();

        byte[] car = IslandWire.move(1, 0, 2, 0, "sit", new double[] {5, 6, 1.2}, true);
        assertThat(car).hasSize(14);
        IslandWire.Move c = IslandWire.readMove(ByteBuffer.wrap(car));
        assertThat(c.carOn()).isTrue();
        assertThat(c.driving()).isTrue();
        assertThat(c.carX()).isCloseTo(5, within(0.01));
        assertThat(c.carHeading()).isCloseTo(1.2, within(Math.toRadians(0.71)));

        assertThat(IslandWire.readMove(ByteBuffer.wrap(new byte[] {2, 0, 0, 0}))).as("짧음").isNull();
        assertThat(IslandWire.readMove(ByteBuffer.wrap(java.util.Arrays.copyOf(m, 14)))).as("차 없는데 14B").isNull();
        byte[] bad = m.clone();
        bad[0] = 1;
        assertThat(IslandWire.readMove(ByteBuffer.wrap(bad))).as("종류").isNull();
        bad = m.clone();
        bad[1] = 7;
        assertThat(IslandWire.readMove(ByteBuffer.wrap(bad)).anim()).as("동작 번호 7 = 학습").isEqualTo("study");
        bad = m.clone();
        bad[1] = (byte) 0x81;
        assertThat(IslandWire.readMove(ByteBuffer.wrap(bad))).as("쓰지 않는 비트").isNull();
    }

    @Test
    @DisplayName("잘린 state 프레임은 읽기 실패")
    void 잘림() {
        byte[] g = HexFormat.of().parseHex(GOLDEN);
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> IslandWire.decode(java.util.Arrays.copyOf(g, g.length - 2), new HashMap<>()))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    @org.junit.jupiter.api.DisplayName("v4 move (14번 T4): ts 뒤 순번 q 2B → 13B · 차 18B, v3(11 · 16B) · v2 는 q 없음(NO_SEQ)")
    void v4_순번() {
        byte[] walk = IslandWire.move(1, 0, 2, 0, "walk", null, false, 70, 65535);
        byte[] car = IslandWire.move(1, 0, 2, 0, "sit", new double[] {3, 4, 0}, true, 70, 7);
        assertThat(walk.length).isEqualTo(13);
        assertThat(car.length).isEqualTo(18);
        IslandWire.Move w = IslandWire.readMove(ByteBuffer.wrap(walk));
        assertThat(w.ts()).isEqualTo(70);
        assertThat(w.q()).isEqualTo(65535);
        IslandWire.Move c = IslandWire.readMove(ByteBuffer.wrap(car));
        assertThat(c.q()).isEqualTo(7);
        assertThat(c.carX()).isEqualTo(3);
        assertThat(IslandWire.readMove(ByteBuffer.wrap(IslandWire.move(1, 0, 2, 0, "walk", null, false, 70))).q()).isEqualTo(IslandWire.NO_SEQ);
        assertThat(IslandWire.readMove(ByteBuffer.wrap(IslandWire.move(1, 0, 2, 0, "walk", null, false))).q()).isEqualTo(IslandWire.NO_SEQ);
        assertThat(IslandWire.readMove(ByteBuffer.wrap(java.util.Arrays.copyOf(walk, 12)))).as("12B 는 모양 틀림").isNull();
    }
}
