package com.ssafy.seoulisland.npc;

import static com.ssafy.seoulisland.npc.NpcChatServiceTest.ME;
import static com.ssafy.seoulisland.npc.NpcChatServiceTest.island;
import static com.ssafy.seoulisland.npc.NpcChatServiceTest.lines;
import static com.ssafy.seoulisland.npc.NpcChatServiceTest.press;
import static com.ssafy.seoulisland.npc.NpcChatServiceTest.seated;
import static com.ssafy.seoulisland.npc.NpcChatServiceTest.service;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.within;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.npc.NpcBondStore.Bond;
import com.ssafy.seoulisland.npc.NpcChatService.ButtonState;
import com.ssafy.seoulisland.npc.NpcChatServiceTest.FakeMemory;
import com.ssafy.seoulisland.npc.NpcChatServiceTest.FakeStage;

/**
 * 9단계 — 거절을 이해할 수 있게 (설계 14-2 R1 · R2 · R6). 시계는 손으로 돌린다 (FakeMemory.now).
 * <ul>
 *   <li>버튼 미리 상태: 잠 칸이면 회색(soon) + 풀리는 섬 시각 · GPU 가 쉬면 회색(no) + 주민다운 한 줄 (버튼 자리는 그대로)</li>
 *   <li>거절 대사에 '언제' · [약속 잡기] → 그 시각에 주민이 먼저 말 걸고 같이 감 (owner 만)</li>
 *   <li>첫 같이 하기는 늘 수락 · 확률 거절은 30분 안 세 번째엔 수락 · 확률 상한 0.45</li>
 * </ul>
 */
class NpcRefusalsTest {

    static PlayerPrincipal someone(String name) {
        return new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), name);
    }

    /** 이미 이 주민과 같이 해 본 사람 (첫 같이 하기가 아님) · 친밀도 new */
    static void veteran(NpcChatService s, UUID player, String code) {
        ((NpcBondStore.Local) s.bonds()).rows.put(player + ":" + code, new Bond(0, 1, island(19 * 60), -1, null, 0, 1));
    }

    @SuppressWarnings("unchecked")
    static Map<String, ButtonState> buttons(Map<String, Object> status) {
        return (Map<String, ButtonState>) status.get("buttons");
    }

    @Test
    @DisplayName("끝 기준: 잠 칸에 대화창을 열면 같이 하기 버튼이 회색(soon) + 풀리는 섬 시각 · 이유 한 줄 — 누르기 전에 보임")
    void sleepingButtonsShowWhen() {
        FakeMemory memory = new FakeMemory();
        memory.now = island(2 * 60); // 김싸피 잠 칸 (0~5시)
        NpcChatService s = service(seated(3, 3), true, 1000, new FakeStage(), memory);

        Map<String, Object> status = s.status(ME, "rangi");
        assertThat(status.get("mode")).isEqualTo(NpcChatService.TALK);
        assertThat(buttons(status)).containsOnlyKeys("go_walk", "go_ride", "follow", "play");
        for (ButtonState b : buttons(status).values()) {
            assertThat(b.state()).isEqualTo(NpcChatService.SOON);
            assertThat(b.until()).isEqualTo(island(5 * 60).toEpochMilli());
            assertThat(b.clock()).isEqualTo("05:00");
            assertThat(b.when()).isEqualTo("아침 5시");
            assertThat(b.doing()).isEqualTo("sleep");
            assertThat(b.note()).isEqualTo("refuse.sleepy");
            assertThat(b.speech()).contains("아침 다섯 시").doesNotContain("{");
        }
        // 실제 남은 시간: 섬 3시간 = 실제 126초
        assertThat(Duration.between(memory.now, island(5 * 60)).toSeconds()).isEqualTo(126);

        memory.now = island(19 * 60); // 저녁 불빛 칸: 사실 거절 없음 (확률은 미리 안 보임)
        assertThat(buttons(s.status(ME, "rangi")).values()).extracting(ButtonState::state).containsOnly(NpcChatService.OK);
    }

    @Test
    @DisplayName("16명 모두: 잠 칸이면 soon · 풀리는 시각은 잠 칸이 끝나는 때 · 이유 한 줄에 그 섬 시각")
    void everyoneSleeps() {
        for (String code : NpcNotes.NPCS) {
            NpcPeople.Slot sleep = NpcPeople.of(code).day().stream().filter(x -> "sleep".equals(x.doing())).findFirst().orElseThrow();
            FakeMemory memory = new FakeMemory();
            memory.now = island(sleep.fromMinute() + 30);
            NpcChatService s = service(seated(3, 3), true, 1000, new FakeStage(), memory);
            // 자정을 넘는 잠 칸 (고판석 21:00~02:00 · 한새봄 22:00~03:00) 은 다음 날 그 시각에 일어난다
            Instant wake = island(sleep.toMinute() + (sleep.toMinute() <= sleep.fromMinute() ? 24 * 60 : 0));
            ButtonState follow = buttons(s.status(ME, code)).get("follow");
            assertThat(follow.state()).as(code).isEqualTo(NpcChatService.SOON);
            // 철이는 일어나도 일하는 날 · 쉬는 날 시간 밖이라 버튼은 쉬는 날 오후 2시부터
            assertThat(follow.clock()).as(code).isEqualTo("factory".equals(code) ? "14:00" : sleep.to());
            assertThat(follow.speech()).as(code + " 이유 한 줄은 일어나는 시각").contains(NpcState.words(wake));

            NpcChatService.ActReply r = s.act(ME, code, press("follow", null));
            assertThat(r.ok()).as(code).isFalse();
            assertThat(r.until()).as(code + " 거절에도 일어나는 시각").isEqualTo(wake.toEpochMilli());
            assertThat(r.speech()).as(code + " {until} 변형").contains(NpcState.words(wake));
        }
    }

    @Test
    @DisplayName("끝 기준: GPU 가 쉬면 버튼 자리는 그대로 — 모두 회색(no) + 주민다운 이유 한 줄 (button.resting) · 모드는 rest")
    void restingKeepsButtons() {
        NpcChatService s = service(seated(0, 0), true, 1000, new FakeStage(), new FakeMemory());
        for (String code : NpcNotes.NPCS) {
            Map<String, Object> status = s.status(ME, code);
            assertThat(status.get("mode")).isEqualTo(NpcChatService.REST);
            assertThat(buttons(status)).hasSize(4);
            assertThat(buttons(status).values()).allSatisfy(b -> {
                assertThat(b.state()).isEqualTo(NpcChatService.NO);
                assertThat(b.note()).isEqualTo("button.resting");
                assertThat(lines(code, "button.resting")).contains(b.speech());
            });
        }
    }

    @Test
    @DisplayName("끝 기준: [약속 잡기] → 그 시각에 주민이 먼저 말 걸고 같이 감 (섬 모두에게 · from = owner · 친밀도 +2) · 지나면 사라짐")
    void promiseIsKept() {
        FakeMemory memory = new FakeMemory();
        memory.now = island(2 * 60);
        FakeStage stage = new FakeStage();
        NpcChatService s = service(seated(3, 3), true, 1000, stage, memory);

        NpcChatService.PromiseReply p = s.promise(ME, "rangi", new NpcChatService.PromiseRequest("go_walk", "gyeongbok"));
        assertThat(p.at()).isEqualTo(island(5 * 60).toEpochMilli());
        assertThat(p.when()).isEqualTo("아침 5시");
        assertThat(p.speech()).contains("아침 다섯 시").contains(NpcPersonas.PLACES.get("gyeongbok")).doesNotContain("{");
        assertThat(s.status(ME, "rangi").get("promise")).isNotNull();

        memory.now = island(4 * 60 + 50);
        s.promiseTick();
        assertThat(stage.announced).as("아직 시각 전").isEmpty();

        memory.now = island(5 * 60);
        s.promiseTick();
        assertThat(stage.told).as("한 사람에게만 보내지 않음 (S6)").isEmpty();
        Map<String, Object> msg = stage.announced.getFirst();
        assertThat(msg).containsEntry("from", "r-" + ME.playerId().toString().substring(0, 4)).containsEntry("promise", true).containsEntry("companion", "start").containsEntry("join", true)
                .containsEntry("act", "go_to").containsEntry("place", "gyeongbok");
        assertThat(lines("rangi", "button.promise").stream().map(t -> t.replace("{place}", NpcPersonas.PLACES.get("gyeongbok"))))
                .contains((String) msg.get("say"));
        assertThat(s.companionOf("rangi", ME.playerId())).isNotNull();
        assertThat(s.bonds().load(ME.playerId(), "rangi").score()).as("약속 지킴 +2").isEqualTo(2);
        assertThat(s.promiseOf("rangi", ME.playerId())).isNull();
        s.promiseTick();
        assertThat(stage.announced).as("한 번만").hasSize(1);

        // 지금 바로 되는 버튼엔 약속이 필요 없음
        memory.now = island(19 * 60);
        PlayerPrincipal other = someone("저녁손님");
        assertThatThrownBy(() -> s.promise(other, "rangi", new NpcChatService.PromiseRequest("go_walk", "gyeongbok")))
                .isInstanceOfSatisfying(ApiProblem.class, e -> assertThat(e.code()).isEqualTo("NPC_NO_PROMISE"));
    }

    @Test
    @DisplayName("약속 시각에 섬에 없으면 기다렸다가 실제 10분 지나면 사라짐 (말 걸지 않음)")
    void promiseExpires() {
        FakeMemory memory = new FakeMemory();
        memory.now = island(2 * 60);
        FakeStage stage = new FakeStage();
        NpcChatService s = service(seated(3, 3), true, 1000, stage, memory);
        s.promise(ME, "mongsil", new NpcChatService.PromiseRequest("go_walk", "gyeongbok"));
        stage.online = false;
        memory.now = island(5 * 60).plusSeconds(30);
        s.promiseTick();
        assertThat(s.promiseOf("mongsil", ME.playerId())).as("기다리는 중").isNotNull();
        memory.now = island(5 * 60).plus(NpcPromises.KEEP);
        s.promiseTick();
        assertThat(s.promiseOf("mongsil", ME.playerId())).isNull();
        stage.online = true;
        s.promiseTick();
        assertThat(stage.told).isEmpty();
    }

    @Test
    @DisplayName("끝 기준: 새 계정 첫 [따라와] 는 늘 수락 (확률 거절 건너뜀) — 이미 같이 해 본 사람은 낯가림 거절이 나옴")
    void firstFollowAlwaysYes() {
        FakeMemory memory = new FakeMemory(); // 저녁 7시: 김싸피 사실 거절 없음, [따라와] 낯가림만 (0.38)
        NpcChatService s = service(seated(3, 3), true, 100_000, new FakeStage(), memory);
        int vetRefused = 0;
        for (int i = 0; i < 60; i++) {
            PlayerPrincipal fresh = someone("새" + i);
            NpcChatService.ActReply r = s.act(fresh, "rangi", press("follow", null));
            assertThat(r.ok()).as("새 계정 첫 따라와").isTrue();
            assertThat(s.bonds().load(fresh.playerId(), "rangi").together()).isEqualTo(1);
            s.act(fresh, "rangi", press("go_back", null));

            PlayerPrincipal vet = someone("헌" + i);
            veteran(s, vet.playerId(), "rangi");
            NpcChatService.ActReply v = s.act(vet, "rangi", press("follow", null));
            if (v.ok()) {
                s.act(vet, "rangi", press("go_back", null));
            } else {
                vetRefused++;
            }
        }
        System.out.printf("첫 따라와: 새 계정 60/60 수락 · 같이 해 본 계정 거절 %d/60%n", vetRefused);
        assertThat(vetRefused).as("같이 해 본 사람은 확률 거절이 남음").isPositive();

        memory.now = island(2 * 60); // 잠 같은 사실 조건은 첫 같이 하기도 그대로
        NpcChatService.ActReply night = s.act(someone("밤손님"), "rangi", press("follow", null));
        assertThat(night.ok()).isFalse();
        assertThat(lines("rangi", "refuse.sleepy").stream().map(t -> t.replace("{until}", "아침 다섯 시"))).contains(night.speech());
    }

    @Test
    @DisplayName("끝 기준: 확률 거절은 3번 연속 안 나옴 (실제 30분 안 두 번 받으면 세 번째 수락) · 첫 확률 거절은 '조금 더 친해지면' 단서")
    void noThirdChanceRefusal() {
        FakeMemory memory = new FakeMemory();
        NpcChatService s = service(seated(3, 3), true, 100_000, new FakeStage(), memory);
        List<String> hints = NpcNotes.all("rangi").stream().filter(n -> "refuse.shy".equals(n.topic()))
                .flatMap(n -> n.replies().stream()).filter(r -> r.when() != null && r.when().containsKey("refused"))
                .map(NpcNotes.Reply::text).toList();
        assertThat(hints).isNotEmpty().allMatch(t -> t.contains("조금 더 친해지면"));
        PlayerPrincipal shy = null;
        for (int i = 0; i < 200 && shy == null; i++) {
            PlayerPrincipal p = someone("주민" + i);
            veteran(s, p.playerId(), "rangi");
            NpcChatService.ActReply r = s.act(p, "rangi", press("follow", null));
            if (!r.ok()) {
                shy = p;
                assertThat(hints).as("첫 확률 거절은 단서 변형").contains(r.speech());
                assertThat(r.until()).as("확률 거절은 시간 조건이 없음").isNull();
            } else {
                s.act(p, "rangi", press("go_back", null));
            }
        }
        assertThat(shy).isNotNull();
        memory.now = memory.now.plusSeconds(20); // 같은 칸 (씨앗이 같아 그대로면 또 거절)
        assertThat(s.act(shy, "rangi", press("follow", null)).ok()).as("두 번째").isFalse();
        memory.now = memory.now.plusSeconds(20);
        assertThat(s.act(shy, "rangi", press("follow", null)).ok()).as("세 번째는 수락").isTrue();
    }

    @Test
    @DisplayName("확률 상한: 모든 chance_by 를 0.45 에서 자름 — 레미 뒹굴 칸(식 0.58) 같이 걷기 거절률 ≈ 0.45")
    void chanceIsCapped() {
        for (String code : NpcNotes.NPCS) {
            for (NpcPeople.Refuse r : NpcPeople.of(code).refuse()) {
                if (r.chance()) {
                    assertThat(NpcPeople.eval(r.cond().chance_by(), NpcState.vars(NpcPeople.of(code), null))).as(code + " 식은 확률 (늘/절대 아님)")
                            .isBetween(0.0, 1.0);
                }
            }
        }
        NpcState lazy = new NpcState(new NpcStateTest.TestClock(NpcState.at(NpcStateTest.calmDay("karaoke"), 12 * 60)));
        NpcState.Snapshot st = lazy.now("karaoke");
        assertThat(st.slot().slot()).isEqualTo("lazy");
        int refused = 0;
        for (int i = 0; i < 1000; i++) {
            refused += lazy.refuse(st, new UUID(7, i), NpcAction.GO_WALK, "gyeongbok").isPresent() ? 1 : 0;
        }
        System.out.printf("레미 뒹굴 칸 같이 걷기 거절률 %.3f (식 %.2f → 상한 %.2f)%n", refused / 1000.0,
                0.4 + NpcPeople.of("karaoke").axes().jp() * 0.2, NpcState.CHANCE_CAP);
        assertThat(0.4 + NpcPeople.of("karaoke").axes().jp() * 0.2).as("식 그대로면").isGreaterThan(0.55);
        assertThat(refused / 1000.0).isCloseTo(NpcState.CHANCE_CAP, within(0.05));
    }
}
