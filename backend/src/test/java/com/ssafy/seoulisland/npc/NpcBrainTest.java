package com.ssafy.seoulisland.npc;

import static com.ssafy.seoulisland.npc.NpcChatServiceTest.service;
import static org.assertj.core.api.Assertions.assertThat;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.npc.NpcChatServiceTest.FakeLlm;
import com.ssafy.seoulisland.npc.NpcChatServiceTest.FakeMemory;
import com.ssafy.seoulisland.npc.NpcChatServiceTest.FakeStage;

/**
 * 주민 생각 (설계 ai-npc-world 8-2 · 8-3 · 8-5, S7 · S8): AI 는 후보 중에서 고르기만 · 서버가 심판 · 계획표 한 줄만 바뀌고 섬에 알림 ·
 * AI 가 없거나 바쁘거나 이상한 대답이면 계획표 그대로 · 번갈아 한 주민씩 · 일지에 남음.
 */
class NpcBrainTest {

    static final Instant NOW = Instant.parse("2026-11-02T05:00:00Z");
    static final String CODE = "seohyun";

    @AfterEach
    void clean() {
        NpcPlan.clearOverrides();
    }

    /** 이 주민의 다음 생각 대상 줄 · 후보 (NpcBrain.think 와 같은 규칙) */
    static NpcPlan.Entry next(String code) {
        long day = NpcState.day(NOW);
        int minute = NpcState.minuteOfDay(NOW);
        return NpcPlan.of(code, day).stream()
                .filter(e -> e.start() >= minute + NpcBrain.LEAD && e.meet() == null && !"sleep".equals(e.doing()))
                .filter(e -> candidates(code, e).size() >= 2)
                .findFirst().orElseThrow();
    }

    static List<String> candidates(String code, NpcPlan.Entry e) {
        return NpcPeople.of(code).day().stream().filter(s -> s.slot().equals(e.slot())).findFirst().orElseThrow()
                .pick().stream().filter(NpcPlan.ACTIVITIES::containsKey).distinct().toList();
    }

    NpcBrain brain(FakeLlm llm, FakeStage stage) {
        NpcChatService chat = service(llm, true, 1000, stage, new FakeMemory());
        return new NpcBrain(llm, chat, Clock.fixed(NOW, ZoneOffset.UTC));
    }

    static FakeLlm answering(AtomicReference<String> answer, int capacity) {
        return new FakeLlm(m -> answer.get()) {
            @Override
            public int capacity() {
                return capacity;
            }
        };
    }

    @Test
    @DisplayName("AI 가 후보 중 다른 행동을 고르면 계획표 그 줄만 바뀌고 섬에 plan 알림 · 시각 · 칸은 그대로 · 일지에 applied")
    void appliesAPickedCandidate() {
        NpcPlan.Entry before = next(CODE);
        String other = candidates(CODE, before).stream().filter(id -> !id.equals(before.id())).findFirst().orElseThrow();
        AtomicReference<String> answer = new AtomicReference<>("{\"pick\": \"" + other + "\", \"why\": \"오늘은 이게 끌려\"}");
        FakeStage stage = new FakeStage();
        FakeLlm llm = answering(answer, 4);
        NpcBrain b = brain(llm, stage);

        Map<String, Object> r = b.think(CODE);
        assertThat(r).containsEntry("result", "applied").containsEntry("pick", other).containsEntry("why", "오늘은 이게 끌려");
        long day = NpcState.day(NOW);
        NpcPlan.Entry after = NpcPlan.of(CODE, day).stream().filter(e -> e.start() == before.start()).findFirst().orElseThrow();
        assertThat(after.id()).isEqualTo(other);
        assertThat(after.end()).isEqualTo(before.end());
        assertThat(after.slot()).isEqualTo(before.slot());
        assertThat(after.at()).isEqualTo(NpcPlan.activity(other).at());
        assertThat(stage.announced).anySatisfy(m -> assertThat(m).containsEntry("code", CODE).containsEntry("plan", day));
        assertThat(b.log().getFirst()).containsEntry("result", "applied");
        // 프롬프트: 후보만 · MBTI 고르는 버릇 · 인생 목표
        String prompt = llm.calls.getLast().toString();
        assertThat(prompt).contains(NpcMbti.of("ENFP").decide()).contains(other);
    }

    @Test
    @DisplayName("심판: 후보에 없는 행동 · 이상한 대답 · AI 실패면 계획표 그대로 (rejected · error) — 주민은 알고리즘대로 산다")
    void refusesBadAnswers() {
        NpcPlan.Entry before = next(CODE);
        long day = NpcState.day(NOW);
        AtomicReference<String> answer = new AtomicReference<>("{\"pick\": \"jinuk_gym\", \"why\": \"헬스\"}");
        FakeStage stage = new FakeStage();
        NpcBrain b = brain(answering(answer, 4), stage);
        assertThat(b.think(CODE)).containsEntry("result", "rejected:not_a_candidate");
        answer.set("음... 잘 모르겠어");
        assertThat(b.think(CODE)).containsEntry("result", "rejected:not_a_candidate");
        assertThat(NpcPlan.of(CODE, day).stream().filter(e -> e.start() == before.start()).findFirst().orElseThrow().id()).isEqualTo(before.id());
        assertThat(stage.announced).noneSatisfy(m -> assertThat(m).containsKey("plan"));

        FakeLlm broken = new FakeLlm(m -> {
            throw new NpcLlm.NpcLlmException("시간 초과", null);
        }) {
            @Override
            public int capacity() {
                return 4;
            }
        };
        assertThat(brain(broken, new FakeStage()).think(CODE).get("result").toString()).startsWith("error:");
    }

    @Test
    @DisplayName("한가할 때만 · 번갈아: AI 자리가 없으면(꺼짐) 생각 안 함 · 켜져 있으면 한 번에 한 주민씩 차례로 · 같은 줄은 두 번 안 고름")
    void onlyWhenIdleAndOneAtATime() {
        AtomicReference<String> answer = new AtomicReference<>("{\"pick\": \"none\", \"why\": \"\"}");
        assertThat(brain(answering(answer, 0), new FakeStage()).tick()).as("AI 꺼짐").isNull();

        FakeLlm llm = answering(answer, 4);
        NpcBrain b = brain(llm, new FakeStage());
        java.util.Set<Object> seen = new java.util.LinkedHashSet<>();
        int thought = 0;
        for (int i = 0; i < NpcBondStore.SIX.size(); i++) {
            Map<String, Object> r = b.tick();
            if (r != null) {
                seen.add(r.get("npc"));
                thought++;
            }
        }
        assertThat(thought).as("한 바퀴에 한 주민 한 번씩 (겹치지 않음)").isEqualTo(seen.size());
        assertThat(seen.size()).as("AI 주민 대부분 (후보가 둘 이상인 다음 줄이 있는 주민)").isGreaterThanOrEqualTo(NpcBondStore.SIX.size() / 2);
        assertThat(llm.calls.size()).as("한 tick 에 AI 한 번").isEqualTo(seen.size());
    }

    @Test
    @DisplayName("같은 시각 같은 행동을 AI 로 고른 다른 주민이 둘이면 셋째는 그대로 (모두가 같은 일을 하지 않게)")
    void crowdRule() {
        long day = NpcState.day(NOW);
        NpcPlan.Entry mine = next(CODE);
        String target = candidates(CODE, mine).stream().filter(id -> !id.equals(mine.id())).findFirst().orElseThrow();
        // 다른 주민 둘이 같은 시각에 같은 행동을 AI 로 골랐다고 친다
        int placed = 0;
        for (String other : NpcBondStore.SIX) {
            if (other.equals(CODE) || placed >= NpcBrain.CROWD) {
                continue;
            }
            NpcPlan.Entry e = NpcPlan.of(other, day).stream().filter(x -> x.covers(mine.start()) && x.meet() == null).findFirst().orElse(null);
            if (e != null) {
                NpcPlan.override(other, day, e.start(), target);
                placed++;
            }
        }
        assertThat(placed).isEqualTo(NpcBrain.CROWD);
        AtomicReference<String> answer = new AtomicReference<>("{\"pick\": \"" + target + "\", \"why\": \"\"}");
        assertThat(brain(answering(answer, 4), new FakeStage()).think(CODE)).containsEntry("result", "rejected:crowd");
    }

    @Test
    @DisplayName("대답 읽기: JSON 한 줄 · 앞뒤 말이 붙어도 칸만 꺼냄 · 없으면 null")
    void field() {
        assertThat(NpcBrain.field("{\"pick\": \"a_b\", \"why\": \"그냥\"}", "pick")).isEqualTo("a_b");
        assertThat(NpcBrain.field("좋아! {\"why\":\"배고파\",\"pick\":\"lunch\"} 끝", "pick")).isEqualTo("lunch");
        assertThat(NpcBrain.field("몰라", "pick")).isNull();
        assertThat(NpcBrain.field(null, "pick")).isNull();
    }
}
