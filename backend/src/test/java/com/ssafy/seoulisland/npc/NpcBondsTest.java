package com.ssafy.seoulisland.npc;

import static com.ssafy.seoulisland.npc.NpcChatServiceTest.ME;
import static com.ssafy.seoulisland.npc.NpcChatServiceTest.island;
import static com.ssafy.seoulisland.npc.NpcChatServiceTest.lines;
import static com.ssafy.seoulisland.npc.NpcChatServiceTest.press;
import static com.ssafy.seoulisland.npc.NpcChatServiceTest.say;
import static com.ssafy.seoulisland.npc.NpcChatServiceTest.seated;
import static com.ssafy.seoulisland.npc.NpcChatServiceTest.service;
import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.time.Instant;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.npc.NpcBondStore.Bond;
import com.ssafy.seoulisland.npc.NpcChatServiceTest.FakeLlm;
import com.ssafy.seoulisland.npc.NpcChatServiceTest.FakeMemory;
import com.ssafy.seoulisland.npc.NpcChatServiceTest.FakeStage;

/** 친밀도 (설계 9장 · 14장 5단계): 점수 규칙 · 단계 · 두 모드 똑같이 · 단계별 대답 · 친구는 거절되던 버튼 일부 수락 */
class NpcBondsTest {

    static final Instant T0 = Instant.parse("2026-10-22T03:00:00Z"); // 서울 낮 12시

    static Bond apply(Bond b, long day, Instant at, String... kinds) {
        return NpcBondStore.apply(b, List.of(kinds), day, at);
    }

    @Test
    @DisplayName("점수: 대화 +2 는 섬 하루 1번 (만남 수도 그때) · 칭찬 +1 · 무례 −3 (0 아래로 안 감) · 동행 · 놀이 +5 · 실제 하루 +10 까지")
    void scoreRules() {
        Bond b = apply(Bond.NONE, 100, T0, "talk");
        assertThat(b.score()).isEqualTo(2);
        assertThat(b.metCount()).isEqualTo(1);
        b = apply(b, 100, T0.plusSeconds(60), "talk", "praise");
        assertThat(b.score()).as("같은 섬 날짜의 대화는 더 안 오름, 칭찬만").isEqualTo(3);
        assertThat(b.metCount()).isEqualTo(1);
        b = apply(b, 100, T0, "insult", "insult");
        assertThat(b.score()).isZero();
        b = apply(b, 101, T0, "talk", "companion", "play", "request");
        assertThat(b.score()).as("그날 이미 +3 받음 → 하루 상한 15 까지 +12 만 (11단계: +10 → +15)").isEqualTo(12);
        assertThat(b.gainToday()).isEqualTo(NpcBondStore.DAY_CAP).isEqualTo(15);
        b = apply(b, 102, T0, "talk", "praise");
        assertThat(b.score()).as("실제 하루 상한").isEqualTo(12);
        assertThat(b.metCount()).as("점수는 막혀도 만남은 셈").isEqualTo(3);
        b = apply(b, 103, T0.plus(Duration.ofDays(1)), "talk", "request");
        assertThat(b.score()).as("다음 날(서울)엔 다시 오름 · 부탁 +3").isEqualTo(17);
    }

    @Test
    @DisplayName("단계: new 0 · known 10+ · friend 40+ · close 100+ · 90일 안 만나면 하나 내려가고, 다음 만남에 점수를 그 단계 바닥으로")
    void stagesAndFade() {
        assertThat(List.of(0, 9, 10, 39, 40, 99, 100, 500).stream().map(s -> new Bond(s, 1, T0, 1, null, 0).stage(T0)))
                .containsExactly("new", "new", "known", "known", "friend", "friend", "close", "close");
        Bond friend = new Bond(55, 20, T0, 1, null, 0);
        assertThat(friend.stage(T0.plus(Duration.ofDays(89)))).isEqualTo("friend");
        assertThat(friend.stage(T0.plus(Duration.ofDays(91)))).isEqualTo("known");
        assertThat(friend.stage(T0.plus(Duration.ofDays(181)))).isEqualTo("new");
        Bond back = apply(friend, 5000, T0.plus(Duration.ofDays(91)), "talk");
        assertThat(back.score()).isEqualTo(12); // known 바닥 10 + 대화 2
        assertThat(back.stage(T0.plus(Duration.ofDays(91)))).isEqualTo("known");
    }

    /** 대화 모드 · 쉬는 모드를 바꿀 수 있는 가짜 모델 */
    static final class Switch extends FakeLlm {
        int capacity = 0;

        Switch() {
            super(m -> NpcChatServiceTest.reply("happy", "none", "", "응, 반가워."));
        }

        @Override
        public int capacity() {
            return capacity;
        }
    }

    @Test
    @DisplayName("대화 모드 · 쉬는 모드 똑같이 +2 (섬 하루 1번) · 대답에 단계 · 동행이 끝나면 +5 ([그래, 가 봐] · 시간이 다 됨)")
    void bothModesCountAndCompanionDone() {
        FakeMemory memory = new FakeMemory();
        Switch llm = new Switch();
        NpcChatService s = service(llm, true, 1000, new FakeStage(), memory);

        NpcChatService.ChatReply rest = s.chat(ME, "rangi", say("뭐 해?"));
        assertThat(rest.mode()).isEqualTo(NpcChatService.REST);
        assertThat(rest.bond()).isEqualTo("new");
        assertThat(s.bonds().load(ME.playerId(), "rangi").score()).isEqualTo(2);
        llm.capacity = 3;
        assertThat(s.chat(ME, "rangi", say("뭐 해?")).mode()).isEqualTo(NpcChatService.TALK);
        assertThat(s.bonds().load(ME.playerId(), "rangi").score()).as("같은 섬 날짜").isEqualTo(2);
        memory.now = memory.now.plus(Duration.ofMinutes(17)); // 섬 하루 ≈ 실제 16.8분
        s.chat(ME, "rangi", say("뭐 해?"));
        Bond b = s.bonds().load(ME.playerId(), "rangi");
        assertThat(b.score()).as("대화 모드도 똑같이").isEqualTo(4);
        assertThat(b.metCount()).isEqualTo(2);

        PlayerPrincipal other = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "주민둘");
        assertThat(s.act(other, "rangi", press("go_walk", "gyeongbok")).ok()).isTrue();
        assertThat(s.act(other, "rangi", press("go_back", null)).ok()).isTrue();
        assertThat(s.bonds().load(other.playerId(), "rangi").score()).isEqualTo(5);
        assertThat(s.act(other, "rangi", press("go_walk", "gyeongbok")).ok()).isTrue();
        memory.now = memory.now.plus(NpcChatService.WALK_FOR).plusSeconds(1);
        s.sweep();
        s.sweep(); // 한 동행에 한 번만
        assertThat(s.bonds().load(other.playerId(), "rangi").score()).isEqualTo(10);
        assertThat(s.bondStages(other)).containsEntry("rangi", "known").containsEntry("mongsil", "new");
    }

    /** 이 사람의 이 주민 친밀도를 정해 둔다 */
    static void befriend(NpcChatService s, UUID player, String code, int score) {
        ((NpcBondStore.Local) s.bonds()).rows.put(player + ":" + code, new Bond(score, 10, island(19 * 60), -1, null, 0, 1));
    }

    /** 쉬는 모드에서 같은 말을 여러 번 해서 나온 대답들 (되풀이 막기로 변형이 돈다) */
    static Set<String> replies(NpcChatService s, PlayerPrincipal who, String code, String message) {
        Set<String> out = new HashSet<>();
        for (int i = 0; i < 8; i++) {
            out.add(s.chat(who, code, say(message)).speech());
        }
        return out;
    }

    @Test
    @DisplayName("끝 기준: 새 계정과 친구 계정이 같은 \"안녕\" 에 다른 대답 (친구는 이름을 부름) · 기억이 있으면 쉬는 모드도 기억 변형")
    void sameWordsDifferentBond() {
        for (String code : NpcNotes.NPCS) {
            NpcChatService s = service(seated(0, 0), true, 1000, new FakeStage(), new FakeMemory());
            PlayerPrincipal stranger = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "새손님");
            PlayerPrincipal friend = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "단골");
            befriend(s, friend.playerId(), code, 45);
            Set<String> a = replies(s, stranger, code, "안녕"), b = replies(s, friend, code, "안녕");
            assertThat(a).as(code + " 새 계정").noneMatch(t -> t.contains("단골") || t.contains("새손님"));
            assertThat(b).as(code + " 친구 계정").anyMatch(t -> t.contains("단골"));
            assertThat(a).as(code + " 새 계정만의 첫인사").anyMatch(t -> !b.contains(t));

            FakeMemory memory = new FakeMemory();
            memory.remember(friend.playerId(), code, "내일 시험이 있다고 했음");
            NpcChatService m = service(seated(0, 0), true, 1000, new FakeStage(), memory);
            String memo = lines(code, "greet").stream().filter(t -> t.contains("지난번")).findFirst().orElseThrow();
            assertThat(replies(m, friend, code, "안녕")).as(code + " has_memory").contains(memo);
        }
    }

    @Test
    @DisplayName("끝 기준: 친구는 거절되던 버튼 일부 수락 — 일 칸 확률 거절(friend 아래만) · 자는 칸(close 아래만)")
    void friendsGetYes() {
        FakeMemory memory = new FakeMemory();
        memory.now = island(12 * 60); // 김싸피 일 칸
        NpcChatService s = service(new FakeLlm(m -> "{}"), true, 1000, new FakeStage(), memory);
        PlayerPrincipal refused = null;
        for (int i = 0; i < 300 && refused == null; i++) {
            PlayerPrincipal p = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "주민" + i);
            NpcRefusalsTest.veteran(s, p.playerId(), "rangi"); // 첫 같이 하기는 확률 거절이 없음 (9단계) → 이미 같이 해 본 사람으로
            NpcChatService.ActReply r = s.act(p, "rangi", press("go_walk", "gyeongbok"));
            if (!r.ok()) { // 일 칸 확률 거절 (9단계: 대사는 '언제' · '조금 더 친해지면' 변형일 수 있음)
                assertThat(r.speech()).isNotBlank().doesNotContain("{");
                refused = p;
            } else if (r.ok()) {
                s.act(p, "rangi", press("go_back", null));
            }
        }
        assertThat(refused).as("일 칸에 같이 걷기를 거절당하는 새 계정").isNotNull();
        befriend(s, refused.playerId(), "rangi", 40);
        assertThat(s.act(refused, "rangi", press("go_walk", "gyeongbok")).ok()).as("같은 사람 · 같은 칸이어도 친구면 수락").isTrue();
        s.act(refused, "rangi", press("go_back", null)); // 섬을 걷는 동행은 주민마다 하나 (S6)

        memory.now = island(2 * 60); // 자는 칸
        PlayerPrincipal friend = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "친구"),
                close = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "단짝");
        befriend(s, friend.playerId(), "rangi", 60);
        befriend(s, close.playerId(), "rangi", 120);
        NpcChatService.ActReply sleepy = s.act(friend, "rangi", press("go_walk", "gyeongbok"));
        assertThat(sleepy.ok()).isFalse();
        assertThat(lines("rangi", "refuse.sleepy").stream().map(t -> t.replace("{until}", "아침 다섯 시"))).contains(sleepy.speech());
        assertThat(s.act(close, "rangi", press("go_walk", "gyeongbok")).ok()).as("단짝이면 밤에도").isTrue();
    }

    @Test
    @DisplayName("지나가며 인사: 친구 이상 줄은 이름 자리표시 · 두 주민 모두")
    void passbyCallsName() {
        for (String code : NpcNotes.NPCS) {
            @SuppressWarnings("unchecked")
            Map<String, Object> one = (Map<String, Object>) ((Map<String, Object>) NpcLines.ALL.get("npcs")).get(code);
            @SuppressWarnings("unchecked")
            List<Map<String, Object>> passby = (List<Map<String, Object>>) one.get("passby");
            assertThat(passby).as(code).anyMatch(l -> String.valueOf(l.get("text")).contains("{name}")
                    && String.valueOf(l.get("when")).contains("friend"));
            assertThat(passby).as(code + " 이름 줄은 친구 이상만").filteredOn(l -> String.valueOf(l.get("text")).contains("{name}"))
                    .allMatch(l -> !String.valueOf(l.get("when")).contains("new") && l.get("when") != null);
        }
    }
}
