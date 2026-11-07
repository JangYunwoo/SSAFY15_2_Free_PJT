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
    @DisplayName("에이전트가 목표보다 적으면 모두 출근한다")
    void 적을_때() {
        List<Member> four = fifty().subList(0, 4);
        Instant t = Instant.parse("2026-11-07T05:00:00Z");
        for (Member m : four) assertThat(AgentRoster.decide(m, four, new Settings("auto", 30, 3), t).onDuty()).isTrue();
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
}
