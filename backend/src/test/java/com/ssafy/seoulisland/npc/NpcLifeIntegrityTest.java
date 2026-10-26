package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 4단계 생활 정합성: 화면이 그리는 계획표(GET /plan = {@link NpcPlan#of})와 대화가 쓰는 지금 상태({@link NpcState#now})가 같은 근원이고,
 * 하루에 빈틈 · 겹침이 없으며 행동끼리 이어진다 (사라짐 · 복제 · 순간이동 없음). 위치는 섬 시계와 계획표로만 정해지므로 재접속해도 같다.
 */
class NpcLifeIntegrityTest {

    static final long DAY0 = NpcState.day(Instant.parse("2026-10-26T00:00:00Z"));

    @Test
    @DisplayName("16명 × 7일: 하루 0~24시를 빈틈 · 겹침 없이 한 행동씩 · 다음 행동은 앞 행동 자리에서 출발 (어제 마지막 자리 → 오늘 첫 행동)")
    void 하루_계획_이어짐() {
        List<String> bad = new ArrayList<>();
        for (String code : NpcNotes.NPCS) {
            for (long day = DAY0; day < DAY0 + 7; day++) {
                List<NpcPlan.Entry> plan = NpcPlan.of(code, day);
                for (int minute = 0; minute < 24 * 60; minute++) {
                    final int m = minute;
                    long covering = plan.stream().filter(e -> e.covers(m)).count();
                    if (covering != 1) {
                        bad.add(code + " " + day + "일 " + minute + "분 행동 " + covering + "개");
                        break;
                    }
                }
                for (int i = 1; i < plan.size(); i++) {
                    if (!plan.get(i).from().equals(plan.get(i - 1).at())) {
                        bad.add(code + " " + day + "일 " + plan.get(i).id() + " 출발 " + plan.get(i).from() + " ≠ 앞 자리 " + plan.get(i - 1).at());
                    }
                }
                String lastYesterday = NpcPlan.of(code, day - 1).getLast().at();
                if (!plan.getFirst().from().equals(lastYesterday)) {
                    bad.add(code + " " + day + "일 첫 행동 출발 " + plan.getFirst().from() + " ≠ 어제 마지막 " + lastYesterday);
                }
            }
        }
        assertThat(bad).isEmpty();
    }

    @Test
    @DisplayName("대화가 쓰는 지금 상태 = 화면 계획표의 그 시각 행동 (지금 하는 일 · 장소를 다르게 말하지 않게) · 같은 시각이면 언제 물어도 같다")
    void 대화_상태와_계획표() {
        List<String> bad = new ArrayList<>();
        for (String code : NpcNotes.NPCS) {
            for (int minute = 0; minute < 24 * 60; minute += 17) {
                Instant at = NpcState.at(DAY0, minute + 0.5);
                NpcState.Snapshot a = new NpcState(Clock.fixed(at, ZoneOffset.UTC)).now(code);
                NpcState.Snapshot b = new NpcState(Clock.fixed(at, ZoneOffset.UTC)).now(code); // 재접속 · 다른 서버 객체
                NpcPlan.Entry e = NpcPlan.at(code, DAY0, minute);
                if (a.activity() == null || !a.activity().id().equals(e.id()) || !a.about().equals(b.about())) {
                    bad.add(code + " " + minute + "분 상태 " + (a.activity() == null ? null : a.activity().id()) + " · 계획표 " + e.id());
                }
                if (!a.tag("doing").equals(b.tag("doing"))) {
                    bad.add(code + " " + minute + "분 doing 이 객체마다 다름");
                }
            }
        }
        assertThat(bad).isEmpty();
    }

    @Test
    @DisplayName("{about} 자리표시는 지금 계획표 행동의 말 ('…중') 이라 노트 대답이 생활과 맞다")
    void 자리표시_생활() {
        for (String code : NpcNotes.NPCS) {
            Instant at = NpcState.at(DAY0, 13 * 60 + 5);
            NpcState.Snapshot now = new NpcState(Clock.fixed(at, ZoneOffset.UTC)).now(code);
            String said = NpcChatService.fill("{about}이야.", "토리", now, null);
            assertThat(said).as(code).isEqualTo(NpcPlan.at(code, DAY0, 13 * 60 + 5).about() + "이야.");
            assertThat(now.about()).as(code + " 활동 말은 '중' 으로 끝남 (노트 문법)").endsWith("중");
        }
    }
}
