package com.ssafy.seoulisland.npc;

import static com.ssafy.seoulisland.npc.NpcChatServiceTest.ME;
import static com.ssafy.seoulisland.npc.NpcChatServiceTest.island;
import static com.ssafy.seoulisland.npc.NpcChatServiceTest.say;
import static com.ssafy.seoulisland.npc.NpcChatServiceTest.service;
import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.npc.NpcBondStore.Bond;
import com.ssafy.seoulisland.npc.NpcBondStore.Rule;
import com.ssafy.seoulisland.npc.NpcChatServiceTest.FakeLlm;
import com.ssafy.seoulisland.npc.NpcChatServiceTest.FakeMemory;
import com.ssafy.seoulisland.npc.NpcChatServiceTest.FakeStage;

/** 6인방 숨겨진 호감도 10단계 (4번 작업 5단계): 경계 · 하루 30 · 최대 2주 · 연속 방문 · 기억 맞추기 · 14일 내림 · 4단계 매핑 · 사용자 격리 */
class NpcBondsTenTest {

    static final Instant T0 = Instant.parse("2026-10-22T03:00:00Z"); // 서울 낮 12시

    static Bond ten(Bond b, Instant at, String... kinds) {
        return NpcBondStore.apply(Rule.TEN, b, List.of(kinds), at.getEpochSecond() / 1000, at);
    }

    @Test
    @DisplayName("6인방만 10단계 규칙 · 나머지 주민은 기존 4단계")
    void ruleBySix() {
        for (String code : NpcBondStore.SIX) {
            assertThat(NpcBondStore.rule(code)).as(code).isSameAs(Rule.TEN);
            assertThat(NpcPeople.of(code).levels()).as(code + " 단계 말투 10줄").hasSize(10);
            assertThat(NpcPeople.of(code).likes()).as(code + " 취향").isNotEmpty();
        }
        assertThat(NpcBondStore.rule("rangi")).isSameAs(Rule.FOUR);
        assertThat(NpcBondStore.rule("kpop")).isSameAs(Rule.FOUR);
        assertThat(NpcPeople.of("rangi").levels()).isEmpty();
    }

    @Test
    @DisplayName("10단계 경계 {0,10,30,60,100,150,200,260,320,380} 와 4단계 매핑 (Lv1 new · 2~3 known · 4~6 friend · 7~10 close)")
    void boundariesAndMapping() {
        int[] scores = {0, 9, 10, 29, 30, 59, 60, 99, 100, 149, 150, 199, 200, 259, 260, 319, 320, 379, 380, 9999};
        int[] levels = {0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9};
        String[] stages = {"new", "new", "known", "known", "known", "known", "friend", "friend", "friend", "friend", "friend", "friend",
                "close", "close", "close", "close", "close", "close", "close", "close"};
        for (int i = 0; i < scores.length; i++) {
            Bond b = new Bond(scores[i], 1, T0, 1, null, 0);
            assertThat(b.level(Rule.TEN, T0)).as("score " + scores[i]).isEqualTo(levels[i]);
            assertThat(b.stage(Rule.TEN, T0)).as("score " + scores[i]).isEqualTo(stages[i]);
        }
        assertThat(new Bond(60, 1, T0, 1, null, 0).stage(T0)).as("4단계 규칙은 그대로 (40+ friend)").isEqualTo("friend");
        assertThat(new Bond(39, 1, T0, 1, null, 0).stage(T0)).isEqualTo("known");
    }

    @Test
    @DisplayName("매일 상한 30 까지 채우면 13일째 Lv10 (최대 2주) · 12일째는 아직 Lv9")
    void maxTwoWeeks() {
        Bond b = Bond.NONE;
        for (int d = 0; d < 13; d++) {
            Instant at = T0.plus(Duration.ofDays(d));
            b = ten(b, at, "talk", "liked", "liked", "liked", "liked", "liked", "recall", "companion");
            assertThat(b.gainToday()).as("하루 상한 30").isEqualTo(30);
            if (d == 11) {
                assertThat(b.level(Rule.TEN, at)).as("12일째").isEqualTo(8);
            }
        }
        assertThat(b.score()).isEqualTo(390);
        assertThat(b.level(Rule.TEN, T0.plus(Duration.ofDays(12)))).as("13일째 Lv10").isEqualTo(9);
    }

    @Test
    @DisplayName("가볍게 하루 10~15점 (대화 · 동행 · 부탁 + 연속 방문) 이면 Lv5(친구) 까지 약 1주")
    void lightPlayAboutAWeek() {
        Bond b = Bond.NONE;
        int reached = -1;
        for (int d = 0; d < 14 && reached < 0; d++) {
            Instant at = T0.plus(Duration.ofDays(d));
            int before = b.score();
            b = ten(b, at, "talk", "companion", "request");
            assertThat(b.score() - before).as("하루 " + d).isBetween(10, 15);
            if (b.level(Rule.TEN, at) >= 4) {
                reached = d + 1;
            }
        }
        assertThat(reached).as("Lv5 닿은 날").isBetween(7, 9);
    }

    @Test
    @DisplayName("연속 방문: 3일째부터 하루 한 번 +3 · 하루 빠지면 다시 1일 · 기억 맞추기는 실제 하루 1번")
    void streakAndRecall() {
        Bond b = ten(Bond.NONE, T0, "talk");
        assertThat(b.streakDays()).isEqualTo(1);
        b = ten(b, T0.plus(Duration.ofDays(1)), "talk");
        assertThat(b.score()).isEqualTo(4);
        b = ten(b, T0.plus(Duration.ofDays(2)), "talk");
        assertThat(b.streakDays()).isEqualTo(3);
        assertThat(b.score()).as("3일째 대화 +2 · 연속 +3").isEqualTo(9);
        b = ten(b, T0.plus(Duration.ofDays(2)).plusSeconds(3600), "talk");
        assertThat(b.score()).as("같은 날 연속 방문은 한 번 (섬 날짜가 바뀐 대화 +2 만)").isEqualTo(11);
        b = ten(b, T0.plus(Duration.ofDays(4)), "talk");
        assertThat(b.streakDays()).as("하루 빠짐").isEqualTo(1);

        Bond r = ten(Bond.NONE, T0, "recall", "recall");
        assertThat(r.score()).as("기억 맞추기 하루 1번").isEqualTo(3);
        r = ten(r, T0.plusSeconds(600), "recall");
        assertThat(r.score()).isEqualTo(3);
        r = ten(r, T0.plus(Duration.ofDays(1)), "recall");
        assertThat(r.score()).isEqualTo(6);
        assertThat(NpcBondStore.apply(Bond.NONE, List.of("recall", "liked", "streak"), 1, T0).score())
                .as("4단계 규칙엔 새 점수 없음").isZero();
    }

    @Test
    @DisplayName("14일 안 오면 한 단계 내림 · Lv5 아래로는 안 내림 · 다음 만남에 점수를 내려간 단계 바닥으로")
    void fade() {
        Bond top = new Bond(380, 50, T0, 1, null, 0);
        assertThat(top.level(Rule.TEN, T0.plus(Duration.ofDays(13)))).isEqualTo(9);
        assertThat(top.level(Rule.TEN, T0.plus(Duration.ofDays(14)))).isEqualTo(8);
        assertThat(top.level(Rule.TEN, T0.plus(Duration.ofDays(28)))).isEqualTo(7);
        assertThat(top.level(Rule.TEN, T0.plus(Duration.ofDays(365)))).as("Lv5 바닥").isEqualTo(4);
        assertThat(new Bond(60, 5, T0, 1, null, 0).level(Rule.TEN, T0.plus(Duration.ofDays(365)))).as("이미 Lv5 아래면 그대로").isEqualTo(3);
        Bond back = ten(top, T0.plus(Duration.ofDays(15)), "talk");
        assertThat(back.score()).as("Lv9 바닥 320 + 대화 2").isEqualTo(322);
    }

    @Test
    @DisplayName("Local 저장소: 6인방은 하루 30 · 기존 주민은 하루 15 그대로 · 사용자 · 주민마다 따로")
    void localStoreIsolated() {
        NpcBondStore.Local store = new NpcBondStore.Local(java.time.Clock.fixed(T0, java.time.ZoneOffset.UTC));
        UUID a = UUID.randomUUID(), b = UUID.randomUUID();
        List<String> many = List.of("companion", "companion", "companion", "companion", "companion", "companion", "companion");
        assertThat(store.record(a, "seoa", many, 1).score()).isEqualTo(30);
        assertThat(store.record(a, "rangi", many, 1).score()).isEqualTo(15);
        assertThat(store.load(b, "seoa")).isEqualTo(Bond.NONE);
        assertThat(store.stages(a)).containsEntry("seoa", "known").containsEntry("rangi", "known");
        assertThat(store.stages(b)).isEmpty();
    }

    @Test
    @DisplayName("대화: 6인방 system 에 공감 규칙 · 사용자 줄에 지금 단계 말투 한 줄 (숫자 없이) · 응답엔 4단계 이름만 · 유저마다 다른 단계")
    void chatPromptAndIsolation() {
        FakeMemory memory = new FakeMemory();
        FakeLlm llm = new FakeLlm(m -> NpcChatServiceTest.reply("happy", "none", "", "헐 진짜요? 완전 대단한데요."));
        NpcChatService s = service(llm, true, 1000, new FakeStage(), memory);
        PlayerPrincipal other = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "주민둘");
        ((NpcBondStore.Local) s.bonds()).rows.put(other.playerId() + ":seoa", new Bond(380, 40, island(19 * 60), -1, null, 0, 3));

        NpcChatService.ChatReply mine = s.chat(ME, "seoa", say("오늘 회사 너무 힘들었어"));
        assertThat(mine.bond()).isEqualTo("new");
        List<NpcLlm.Message> sent = llm.calls.getLast();
        assertThat(sent.getFirst().content()).contains("상대 편").contains("반박").contains("훈계");
        String levels0 = NpcPeople.of("seoa").levels().get(0);
        assertThat(sent.getLast().content()).contains("호감 단계: " + levels0);

        NpcChatService.ChatReply theirs = s.chat(other, "seoa", say("오늘 회사 너무 힘들었어"));
        assertThat(theirs.bond()).isEqualTo("close");
        assertThat(llm.calls.getLast().getLast().content()).contains("호감 단계: " + NpcPeople.of("seoa").levels().get(9));
        assertThat(s.bonds().load(ME.playerId(), "seoa").score()).as("다른 유저 점수와 안 섞임").isEqualTo(2);
        assertThat(s.bondStages(ME)).containsEntry("seoa", "new");
        assertThat(s.bondStages(other)).containsEntry("seoa", "close");

        // 기존 주민 프롬프트엔 공감 규칙 · 단계 줄 없음
        s.chat(ME, "rangi", say("안녕"));
        assertThat(llm.calls.getLast().getFirst().content()).doesNotContain("상대 편이야");
        assertThat(llm.calls.getLast().getLast().content()).doesNotContain("호감 단계");
    }

    @Test
    @DisplayName("취향 칭찬(서현) +6 · 기억 맞추기: 어제 한 일 · 내가 알게 된 그 주민 이야기만 (다른 유저 수첩은 안 봄)")
    void likedAndRecall() {
        FakeMemory memory = new FakeMemory();
        NpcChatService s = service(new FakeLlm(m -> NpcChatServiceTest.reply("happy", "none", "", "헐 고마워!")), true, 1000,
                new FakeStage(), memory);
        s.chat(ME, "seohyun", say("너 그림 진짜 최고다 천재야"));
        assertThat(s.bonds().load(ME.playerId(), "seohyun").score()).as("대화 2 + 취향 칭찬 6").isEqualTo(8);

        long day = Math.max(NpcState.day(memory.now), NpcCareer.DATA.startDay() + 5);
        NpcCareer.Result yesterday = NpcCareer.yesterday("dohyun", day);
        assertThat(s.recalls(ME.playerId(), "dohyun", "어제 " + yesterday.verb() + " 어땠어?", day)).isTrue();
        assertThat(s.recalls(ME.playerId(), "dohyun", "안녕 반가워", day)).isFalse();
        assertThat(s.recalls(ME.playerId(), "rangi", "어제 " + yesterday.verb(), day)).as("6인방만").isFalse();

        PlayerPrincipal other = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "주민둘");
        s.facts().learn(other.playerId(), "dohyun", List.of("dohyun.home"));
        String word = NpcChatService.recallWords(NpcKnown.of("dohyun").stream().filter(f -> f.id().equals("dohyun.home")).findFirst()
                .orElseThrow().text()).getFirst();
        assertThat(s.recalls(other.playerId(), "dohyun", word + " 잘 있어?", day)).isTrue();
        assertThat(s.recalls(ME.playerId(), "dohyun", word + " 잘 있어?", day)).as("내가 모르는 이야기").isFalse();
        List<String> all = new ArrayList<>();
        NpcBondStore.SIX.forEach(code -> all.addAll(NpcPeople.of(code).likes()));
        assertThat(all).contains("kart", "gyeongbok", "praise", "request");
    }
}
