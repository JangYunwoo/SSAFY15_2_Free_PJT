package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.OptionalInt;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 대화 자리: GPU 가 감당하는 만큼만 앉히고 나머지는 줄, 앉은 사람은 끝까지 · 말이 없거나 맺으면 자리를 넘긴다 */
class NpcSeatsTest {

    Instant now = Instant.parse("2026-10-23T07:00:00Z");
    final Clock clock = new Clock() {
        @Override
        public java.time.ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(java.time.ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    };
    final UUID a = UUID.randomUUID(), b = UUID.randomUUID(), c = UUID.randomUUID();

    @Test
    @DisplayName("자리만큼 앉히고 나머지는 줄 순서대로, 앉은 사람은 계속 말할 수 있다")
    void seatsThenLine() {
        NpcSeats seats = new NpcSeats(clock);
        assertThat(seats.admit(a, 2)).isEmpty();
        assertThat(seats.admit(b, 2)).isEmpty();
        assertThat(seats.admit(c, 2)).hasValue(1);
        assertThat(seats.admit(a, 2)).isEmpty(); // 앉은 사람은 계속
        assertThat(seats.used()).isEqualTo(2);
        assertThat(seats.waiting()).isEqualTo(1);
    }

    @Test
    @DisplayName("대화를 맺으면 줄의 첫 사람이 앉고, 줄 뒤 사람이 새치기하지 못한다")
    void releaseLetsTheLineIn() {
        NpcSeats seats = new NpcSeats(clock);
        UUID d = UUID.randomUUID();
        seats.admit(a, 1);
        assertThat(seats.admit(b, 1)).hasValue(1);
        assertThat(seats.admit(c, 1)).hasValue(2);
        seats.release(a);
        assertThat(seats.admit(c, 1)).hasValue(2); // b 차례
        assertThat(seats.admit(b, 1)).isEmpty();
        assertThat(seats.admit(d, 1)).hasValue(2);
    }

    @Test
    @DisplayName("1분 동안 말이 없으면 자리를 비우고, 줄에서 다시 안 묻는 사람은 빠진다")
    void idleAndGone() {
        NpcSeats seats = new NpcSeats(clock);
        seats.admit(a, 1);
        assertThat(seats.admit(b, 1)).hasValue(1);
        now = now.plus(NpcSeats.WAIT_GONE).plusSeconds(1);
        assertThat(seats.waiting()).isZero(); // b 는 떠났다
        now = now.plus(NpcSeats.IDLE);
        assertThat(seats.used()).isZero();
        assertThat(seats.admit(c, 1)).isEmpty();
    }

    @Test
    @DisplayName("제한 없음(로컬 Ollama)이면 모두 앉는다 · 자리가 줄면 새 사람만 막는다")
    void unlimitedAndShrinking() {
        NpcSeats seats = new NpcSeats(clock);
        for (int i = 0; i < 50; i++) {
            assertThat(seats.admit(UUID.randomUUID(), Integer.MAX_VALUE)).isEmpty();
        }
        NpcSeats few = new NpcSeats(clock);
        few.admit(a, 2);
        few.admit(b, 2);
        assertThat(few.admit(a, 1)).isEmpty(); // GPU 가 버거워 자리가 1로 줄어도 앉은 사람은 끝까지
        assertThat(few.admit(c, 1)).isEqualTo(OptionalInt.of(1));
        now = now.plus(Duration.ofSeconds(5));
        assertThat(few.used()).isEqualTo(2);
    }
}
