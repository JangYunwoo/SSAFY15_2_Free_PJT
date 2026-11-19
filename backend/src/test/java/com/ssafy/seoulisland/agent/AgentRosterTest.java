package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.agent.AgentRoster.Member;
import com.ssafy.seoulisland.agent.AgentRoster.Settings;

class AgentRosterTest {

    static List<Member> fifty() {
        List<Member> out = new ArrayList<>();
        for (int i = 0; i < 50; i++) {
            List<Integer> hours = i % 3 == 0 ? null : List.of((i * 5) % 24, (i * 5 + 8) % 24);
            out.add(new Member(UUID.nameUUIDFromBytes(("a" + i).getBytes()), "에이" + i, hours, true));
        }
        return out;
    }

    @Test
    @DisplayName("50명 · 목표 30명: 하루 동안 출근 인원 평균이 목표 근처(쉬는 시간 보정 포함)이고 사람마다 돌아가며 출근한다")
    void 평균_인원() {
        List<Member> all = fifty();
        Settings s = new Settings("auto", 30, 3);
        Instant t0 = Instant.parse("2026-11-07T00:00:00Z");
        double sum = 0;
        int samples = 0;
        java.util.Set<UUID> everOn = new java.util.HashSet<>();
        for (Instant t = t0; t.isBefore(t0.plus(Duration.ofDays(2))); t = t.plus(Duration.ofMinutes(20))) {
            int on = 0;
            for (Member m : all) if (AgentRoster.decide(m, all, s, t).onDuty()) { on++; everOn.add(m.playerId()); }
            sum += on;
            samples++;
        }
        double avg = sum / samples;
        assertThat(avg).isEqualTo(30.0);
        assertThat(everOn).hasSize(50);
    }

    @Test
    @DisplayName("한 명 출퇴근 상태: 실행기가 바꾼 뒤에 같은 값을 읽으면 반영됨, 아직이면 대기, 2분 넘게 안 읽으면 미응답, 기록이 없으면 없음")
    void 한명_출퇴근_상태() {
        UUID id = UUID.nameUUIDFromBytes("duty-one".getBytes());
        Instant now = Instant.parse("2026-11-10T03:00:00Z");
        Instant changed = now.minusSeconds(10);
        AgentRoster.Duty on = new AgentRoster.Duty(true, null, "관리자 개별 출근", "individual", true);
        var applied = AgentRoster.dutyStatusOf(id, "하나", true, true, on, true, new AgentRoster.Ack(3, true, now.minusSeconds(2)), 3, changed, now);
        assertThat(applied).containsEntry("online", true).containsEntry("onDuty", true).containsEntry("individual", "in").containsEntry("mode", "individual");
        assertThat(((java.util.Map<?, ?>) applied.get("runner")).get("state")).isEqualTo("applied");
        // 바꾸기 전에 읽은 값: 대기
        var before = AgentRoster.dutyStatusOf(id, "하나", true, true, on, false, new AgentRoster.Ack(3, true, changed.minusSeconds(5)), 3, changed, now);
        assertThat(((java.util.Map<?, ?>) before.get("runner")).get("state")).isEqualTo("waiting");
        // 다른 출근 값을 읽음: 대기
        var other = AgentRoster.dutyStatusOf(id, "하나", true, true, on, false, new AgentRoster.Ack(3, false, now.minusSeconds(1)), 3, changed, now);
        assertThat(((java.util.Map<?, ?>) other.get("runner")).get("state")).isEqualTo("waiting");
        // 전체 설정 버전을 아직 안 읽음: 대기
        var oldVersion = AgentRoster.dutyStatusOf(id, "하나", null, true, on, false, new AgentRoster.Ack(2, true, now.minusSeconds(1)), 3, null, now);
        assertThat(((java.util.Map<?, ?>) oldVersion.get("runner")).get("state")).isEqualTo("waiting");
        assertThat(oldVersion).containsEntry("individual", "auto");
        // 2분 넘게 안 읽음: 실행기 미응답
        var stale = AgentRoster.dutyStatusOf(id, "하나", false, true, new AgentRoster.Duty(false, null, "관리자 개별 퇴근", "individual", false), false,
                new AgentRoster.Ack(3, true, now.minusSeconds(180)), 3, changed, now);
        assertThat(((java.util.Map<?, ?>) stale.get("runner")).get("state")).isEqualTo("stale");
        assertThat(stale).containsEntry("individual", "out").containsEntry("onDuty", false);
        // 실행기가 한 번도 안 읽음
        var none = AgentRoster.dutyStatusOf(id, "하나", null, true, on, false, null, 3, null, now);
        assertThat(((java.util.Map<?, ?>) none.get("runner")).get("state")).isEqualTo("none");
        // 바꾼 기록이 없으면 버전 · 값만 본다
        var noChange = AgentRoster.dutyStatusOf(id, "하나", null, true, on, false, new AgentRoster.Ack(3, true, now.minusSeconds(50)), 3, null, now);
        assertThat(((java.util.Map<?, ?>) noChange.get("runner")).get("state")).isEqualTo("applied");
    }

    @Test
    @DisplayName("dutyChangedAt(jsonb 시각 글자)을 읽고, 이상한 값은 null")
    void 바꾼_시각_읽기() {
        assertThat(AgentRoster.instantOrNull("2026-11-10T12:00:00.123456+09:00")).isEqualTo(Instant.parse("2026-11-10T03:00:00.123456Z"));
        assertThat(AgentRoster.instantOrNull("2026-11-10 12:00:00+09:00")).isEqualTo(Instant.parse("2026-11-10T03:00:00Z"));
        assertThat(AgentRoster.instantOrNull("어제")).isNull();
    }

    @Test
    @DisplayName("관리자 개별 출퇴근은 모두 출근 · 모두 퇴근 · 고정 · 자동 교대보다 우선한다")
    void 개별_우선() {
        List<Member> all = fifty();
        Member me = all.get(2);
        Instant t = Instant.parse("2026-11-07T05:00:00Z");
        Member in = new Member(me.playerId(), me.nickname(), null, true, true);
        Member out = new Member(me.playerId(), me.nickname(), null, true, false);
        for (String mode : List.of("auto", "all_in", "all_out", "fixed")) {
            assertThat(AgentRoster.decide(in, all, new Settings(mode, 0, 3), t).onDuty()).as(mode).isTrue();
            assertThat(AgentRoster.decide(out, all, new Settings(mode, 500, 3), t).onDuty()).as(mode).isFalse();
            assertThat(AgentRoster.decide(in, all, new Settings(mode, 0, 3), t).mode()).isEqualTo("individual");
        }
        // 다른 에이전트는 개별 설정의 영향을 받지 않는다
        Member other = all.get(3);
        assertThat(AgentRoster.decide(other, all, new Settings("all_out", 30, 3), t).onDuty()).isFalse();
        assertThat(AgentRoster.decide(other, all, new Settings("all_in", 30, 3), t).onDuty()).isTrue();
    }

    @Test
    @DisplayName("같은 교대 안에서는 결과가 같고, 모두 출근 · 모두 퇴근 · 관리자가 끈 에이전트를 따른다")
    void 모드() {
        List<Member> all = fifty();
        Member me = all.get(1);
        Instant t = Instant.parse("2026-11-07T05:00:00Z");
        Settings auto = new Settings("auto", 30, 3);
        assertThat(AgentRoster.decide(me, all, auto, t).onDuty()).isEqualTo(AgentRoster.decide(me, all, auto, t.plusSeconds(1)).onDuty());
        assertThat(AgentRoster.decide(me, all, new Settings("all_in", 30, 3), t).onDuty()).isTrue();
        assertThat(AgentRoster.decide(me, all, new Settings("all_out", 30, 3), t).onDuty()).isFalse();
        Member off = new Member(me.playerId(), me.nickname(), null, false);
        assertThat(AgentRoster.decide(off, all, new Settings("all_in", 30, 3), t).onDuty()).isFalse();
        assertThat(AgentRoster.decide(me, all, auto, t).until()).isAfter(t);
    }

    @Test
    @DisplayName("개별 출퇴근은 전역 교대보다 우선하고, 관리자가 끈 에이전트는 개별 출근도 막는다")
    void 개별_출퇴근() {
        Instant now = Instant.parse("2026-11-07T05:00:00Z");
        Member on = new Member(UUID.randomUUID(), "개별출근", null, true, true);
        Member out = new Member(UUID.randomUUID(), "개별퇴근", null, true, false);
        Member disabled = new Member(UUID.randomUUID(), "꺼짐", null, false, true);
        List<Member> all = List.of(on, out, disabled);
        assertThat(AgentRoster.decide(on, all, new Settings("all_out", 0, 3), now))
                .extracting(AgentRoster.Duty::onDuty, AgentRoster.Duty::forced, AgentRoster.Duty::mode)
                .containsExactly(true, true, "individual");
        assertThat(AgentRoster.decide(out, all, new Settings("all_in", 3, 3), now).onDuty()).isFalse();
        assertThat(AgentRoster.decide(disabled, all, new Settings("all_in", 3, 3), now).onDuty()).isFalse();
    }

    @Test
    @DisplayName("에이전트가 목표보다 적으면 모두 출근한다")
    void 적을_때() {
        List<Member> four = fifty().subList(0, 4);
        Instant t = Instant.parse("2026-11-07T05:00:00Z");
        for (Member m : four) assertThat(AgentRoster.decide(m, four, new Settings("auto", 30, 3), t).onDuty()).isTrue();
    }

    @Test
    @DisplayName("관리자 고정 출퇴근: 개인 접속 시간대와 상관없이 KST 고정 시간에 모두 출근(forced), 밖이면 모두 퇴근 · 자정 넘김 · 다음 전환 시각")
    void 고정_출퇴근() {
        List<Member> all = fifty();
        Settings fixed = new Settings("fixed", 30, 3, 9 * 60, 22 * 60, 5);
        Instant kst10 = Instant.parse("2026-11-07T01:00:00Z"); // KST 10:00
        Instant kst23 = Instant.parse("2026-11-07T14:00:00Z"); // KST 23:00
        for (Member m : all) {
            AgentRoster.Duty on = AgentRoster.decide(m, all, fixed, kst10);
            assertThat(on.onDuty()).isTrue();
            assertThat(on.forced()).isTrue();
            assertThat(on.mode()).isEqualTo("fixed");
            assertThat(on.until()).isEqualTo(Instant.parse("2026-11-07T13:00:00Z")); // KST 22:00
            assertThat(AgentRoster.decide(m, all, fixed, kst23).onDuty()).isFalse();
        }
        Member off = new Member(UUID.randomUUID(), "끈사람", null, false);
        assertThat(AgentRoster.decide(off, all, fixed, kst10).onDuty()).as("관리자가 끈 에이전트는 고정이어도 퇴근").isFalse();
        assertThat(AgentRoster.inFixedWindow(23 * 60, 22 * 60, 6 * 60)).isTrue();
        assertThat(AgentRoster.inFixedWindow(5 * 60, 22 * 60, 6 * 60)).isTrue();
        assertThat(AgentRoster.inFixedWindow(12 * 60, 22 * 60, 6 * 60)).isFalse();
        assertThat(AgentRoster.nextFixedSwitch(kst23, 9 * 60, 22 * 60)).isEqualTo(Instant.parse("2026-11-08T00:00:00Z")); // 다음날 KST 09:00
        assertThat(AgentRoster.minuteOf("09:30", 0)).isEqualTo(570);
        assertThat(AgentRoster.minuteOf(null, 42)).isEqualTo(42);
        assertThat(AgentRoster.clockText(570)).isEqualTo("09:30");
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> AgentRoster.minuteOf("25:00", 0)).hasMessageContaining("HH:MM");
    }

    @Test
    @DisplayName("전달 상태: 모두 지금 버전을 읽어야 confirmed, 2분 안이면 기다림 · 넘으면 실패로 센다")
    void 전달_상태() {
        List<Member> two = fifty().subList(0, 2);
        Instant changed = Instant.parse("2026-11-07T00:00:00Z");
        java.util.Map<UUID, Long> acked = new java.util.HashMap<>(java.util.Map.of(two.get(0).playerId(), 3L));
        var waiting = AgentRoster.deliveryOf(two, acked, 3, changed, changed.plusSeconds(30));
        assertThat(waiting).containsEntry("acked", 1L).containsEntry("waiting", 1L).containsEntry("failed", 0L).containsEntry("confirmed", false);
        var late = AgentRoster.deliveryOf(two, acked, 3, changed, changed.plusSeconds(300));
        assertThat(late).containsEntry("waiting", 0L).containsEntry("failed", 1L).containsEntry("confirmed", false);
        acked.put(two.get(1).playerId(), 3L);
        assertThat(AgentRoster.deliveryOf(two, acked, 3, changed, changed.plusSeconds(300))).containsEntry("confirmed", true).containsEntry("failed", 0L);
        assertThat(AgentRoster.deliveryOf(List.of(), acked, 3, changed, changed)).containsEntry("confirmed", true).containsEntry("targets", 0);
    }

    @Test
    @DisplayName("실제 사용자 수만큼 자동 교대의 AI 목표를 줄이고, 강제 모드는 줄이지 않는다")
    void 실제_사용자_대체() {
        Settings auto = new Settings("auto", 300, 3);
        assertThat(AgentRoster.effective(auto, 0).targetOnline()).isEqualTo(300);
        assertThat(AgentRoster.effective(auto, 37).targetOnline()).isEqualTo(263);
        assertThat(AgentRoster.effective(auto, 999).targetOnline()).isZero();
        assertThat(AgentRoster.effective(new Settings("all_in", 300, 3), 37).targetOnline()).isEqualTo(300);

        List<Member> all = fifty();
        Instant now = Instant.parse("2026-11-07T05:00:00Z");
        Settings replaced = AgentRoster.effective(new Settings("auto", 30, 3), 7);
        assertThat(all.stream().filter(m -> AgentRoster.decide(m, all, replaced, now).onDuty()).count()).isEqualTo(23);
    }

    @Test
    @DisplayName("실행기 명단은 전체 카드 앞부분이 아니라 현재 자동 교대에서 선택된 로그인 id다")
    void 실행기_교대_명단() {
        List<Member> all = fifty().stream()
                .map(m -> new Member(m.playerId(), "login-" + m.nickname(), m.nickname(), m.activeHours(), m.enabled(), m.forcedDuty())).toList();
        Settings settings = new Settings("auto", 4, 3);
        Instant now = Instant.parse("2026-11-07T05:00:00Z");
        List<String> selected = all.stream().filter(m -> AgentRoster.decide(m, all, settings, now).onDuty()).map(Member::loginId).toList();
        assertThat(selected).hasSize(4);
        assertThat(selected).isNotEqualTo(all.subList(0, 4).stream().map(Member::loginId).toList());
    }

    static List<Member> many(int n) {
        List<Member> out = new ArrayList<>();
        for (int i = 0; i < n; i++) out.add(new Member(UUID.nameUUIDFromBytes(("cap" + i).getBytes()), "상한" + i, null, true));
        return out;
    }

    @Test
    @DisplayName("동시 출근 절대 상한 50명: 모두 출근 · 고정 출근 · 교대 목표 500 이어도 50명을 넘지 않는다")
    void 출근_상한_50명() {
        List<Member> all = many(120);
        Instant kst10 = Instant.parse("2026-11-07T01:00:00Z");
        for (Settings s : List.of(new Settings("all_in", 0, 3), new Settings("auto", 500, 3), new Settings("fixed", 0, 3, 540, 1320, 1))) {
            long on = all.stream().filter(m -> AgentRoster.decide(m, all, s, kst10).onDuty()).count();
            assertThat(on).as(s.mode()).isEqualTo(AgentRoster.ONLINE_CAP);
            assertThat(all.stream().filter(m -> !AgentRoster.decide(m, all, s, kst10).onDuty()).map(m -> AgentRoster.decide(m, all, s, kst10).reason()))
                    .as(s.mode()).allMatch(r -> r.equals("접속 상한"));
        }
    }

    @Test
    @DisplayName("상한 안 순서: 관리자 개별 출근이 먼저 자리를 받는다")
    void 개별_출근이_먼저() {
        List<Member> all = new ArrayList<>(many(80));
        Member pinned = new Member(UUID.nameUUIDFromBytes("pinned".getBytes()), "고정", null, true, true);
        all.add(pinned);
        Instant t = Instant.parse("2026-11-07T01:00:00Z");
        assertThat(AgentRoster.decide(pinned, all, new Settings("all_in", 0, 3), t).onDuty()).isTrue();
        assertThat(all.stream().filter(m -> AgentRoster.decide(m, all, new Settings("all_in", 0, 3), t).onDuty()).count()).isEqualTo(50);
    }
}
