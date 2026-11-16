package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.npc.NpcChatService.ChatReply;
import com.ssafy.seoulisland.npc.NpcChatService.ChatRequest;
import com.ssafy.seoulisland.npc.NpcChatService.Turn;
import com.ssafy.seoulisland.npc.NpcLlm.Message;
import com.ssafy.seoulisland.npc.NpcLlm.NpcLlmException;

import tools.jackson.databind.json.JsonMapper;

/** LLM NPC 대화: 성격은 서버가 정하고, 모델 응답은 다시 검사하고, 실패하면 503 */
class NpcChatServiceTest {

    static final JsonMapper JSON = JsonMapper.builder().build();
    static final PlayerPrincipal ME = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "주민하나");

    /** 받은 메시지를 모아 두고 정해 둔 답을 돌려주는 가짜 LLM */
    static class FakeLlm implements NpcLlm {
        final List<List<Message>> calls = new ArrayList<>();
        final Function<List<Message>, String> answer;

        FakeLlm(Function<List<Message>, String> answer) {
            this.answer = answer;
        }

        @Override
        public String complete(List<Message> messages) {
            calls.add(messages);
            return answer.apply(messages);
        }
    }

    /** 알린 대사 · 한 사람에게 보낸 행동을 모아 두는 가짜 섬. online 이면 말 건 회원이 섬에 있다. 대화 멈춤(hold) 알림은 따로 모은다 */
    static final class FakeStage implements NpcStage {
        final List<Map<String, Object>> announced = new ArrayList<>();
        final List<Map<String, Object>> holds = new ArrayList<>();
        final List<Map<String, Object>> told = new ArrayList<>();
        final List<UUID> toldTo = new ArrayList<>();
        boolean online = true;
        final List<String> asks = new ArrayList<>();

        @Override
        public void announce(Map<String, Object> msg) {
            (msg.containsKey("hold") ? holds : announced).add(msg);
        }

        @Override
        public boolean ask(UUID playerId, String npcCode, String text, java.util.Collection<UUID> audience) {
            asks.add(npcCode + ":" + text + (audience == null ? "" : ":" + audience.size()));
            return true;
        }

        @Override
        public void tell(UUID playerId, Map<String, Object> msg) {
            toldTo.add(playerId);
            told.add(msg);
        }

        @Override
        public String residentIdOf(UUID playerId) {
            return online ? "r-" + playerId.toString().substring(0, 4) : null;
        }

        @Override
        public int population() {
            return 3;
        }
    }

    static NpcChatService service(NpcLlm llm, boolean enabled, int limit) {
        return service(llm, enabled, limit, new FakeStage());
    }

    /** 메모리에 두는 기억 저장소 (NpcMemories 와 같은 규칙: 같은 사실은 한 번 · 최근 5개) */
    static final class FakeMemory implements NpcMemoryStore {
        final Map<String, Memory> rows = new java.util.HashMap<>();
        /** 섬 저녁 7시 (서울 2026-10-22 목요일 낮 12시 13분쯤) — 김싸피 불빛 구경 칸: 확률 거절 조건이 없는 칸 */
        Instant now = island(19 * 60);
        boolean broken = false;
        /** 기억 읽기가 실패 (DB 꺼짐, 3단계) */
        boolean brokenLoad = false;

        @Override
        public Memory load(UUID playerId, String npcCode) {
            if (brokenLoad) {
                throw new IllegalStateException("DB 꺼짐");
            }
            return rows.getOrDefault(playerId + npcCode, Memory.NONE);
        }

        @Override
        public void remember(UUID playerId, String npcCode, String fact) {
            if (broken) {
                throw new IllegalStateException("DB 꺼짐");
            }
            Memory m = load(playerId, npcCode);
            List<String> facts = new ArrayList<>(m.facts());
            if (!fact.isEmpty() && !facts.contains(fact)) {
                facts.add(fact);
            }
            boolean same = m.lastTalkedAt() != null && m.lastTalkedAt().isAfter(now.minus(SAME_MEETING));
            rows.put(playerId + npcCode, new Memory(List.copyOf(facts.subList(Math.max(0, facts.size() - MAX_FACTS), facts.size())),
                    same ? m.talks() : m.talks() + 1, now));
        }
    }

    /** 2026-10-22 의 섬 날짜에서 섬 시계 minute 분 */
    /** 시험 시각(섬 저녁 7시)에 김싸피가 계획표에서 하는 작은 행동의 말 (4단계: 상황 줄은 칸 대신 계획표 행동) */
    static String eveningAbout() {
        Instant t = island(19 * 60);
        return NpcPlan.at("rangi", NpcState.day(t), NpcState.minuteOfDay(t)).about();
    }

    static Instant island(double minute) {
        return NpcState.at(NpcState.day(Instant.parse("2026-10-22T03:00:00Z")), minute);
    }

    /** 이 주제 노트의 모든 대사 (버튼 대사는 상태 · 되풀이 막기에 따라 변형이 바뀐다) */
    static List<String> lines(String code, String topic) {
        return NpcNotes.all(code).stream().filter(n -> topic.equals(n.topic()))
                .flatMap(n -> n.replies().stream().map(NpcNotes.Reply::text)).toList();
    }

    static NpcChatService service(NpcLlm llm, boolean enabled, int limit, NpcStage stage) {
        return service(llm, enabled, limit, stage, new FakeMemory());
    }

    static NpcChatService service(NpcLlm llm, boolean enabled, int limit, NpcStage stage, FakeMemory memory) {
        Clock clock = new Clock() {
            @Override
            public java.time.ZoneId getZone() {
                return java.time.ZoneOffset.UTC;
            }

            @Override
            public Clock withZone(java.time.ZoneId zone) {
                return this;
            }

            @Override
            public Instant instant() {
                return memory.now;
            }
        };
        NpcChatService s = new NpcChatService(new NpcProperties(enabled, null, null, null, limit, Duration.ofMinutes(1), null, true), llm, JSON,
                stage, memory, clock);
        s.llmEveryone(true); // 기존 LLM 흐름 시험은 김싸피 · 몽실 사장 대사로 쓴다 (7단계 되돌리기 스위치). 실제 전환은 NpcSixOnlyLlmTest
        s.busyAvoid(false); // 쉬는 모드 노트 흐름 시험 — 바쁨 첫마디는 busyAvoidsByMbti 가 켜고 본다
        return s;
    }

    /** 계획표 · 대화 멈춤 시험용 (NpcPlanTest): 시계를 손으로 돌림 */
    static NpcChatService service(NpcStage stage, Clock clock) {
        NpcChatService s = new NpcChatService(new NpcProperties(true, null, null, null, 20, Duration.ofMinutes(1), null, true),
                new FakeLlm(m -> reply("neutral", "none", "", "응")), JSON, stage, new FakeMemory(), clock);
        s.llmEveryone(true);
        return s;
    }

    static String reply(String emotion, String action, String place, String speech) {
        return "{\"emotion\":\"" + emotion + "\",\"action\":\"" + action + "\",\"place\":\"" + place + "\",\"speech\":\"" + speech + "\"}";
    }

    /** 지난 대화를 서버 대화 기록에 심는다 (화면 history 는 서버가 안 믿으므로, 이어지는 대화 평가는 이렇게 시작한다) */
    static void seed(NpcChatService s, UUID player, String npc, List<Turn> history) {
        for (Turn t : history == null ? List.<Turn>of() : history) {
            if ("npc".equals(t.who())) {
                s.heard(player, npc, null, t.text());
            } else {
                s.heard(player, npc, t.text(), null);
            }
        }
    }

    static ChatRequest say(String text) {
        return new ChatRequest(text, List.of());
    }

    static NpcChatService.Said said(String speech) {
        return new NpcChatService.Said(speech, "neutral", "");
    }

    static NpcChatService.ActRequest press(String action, String place) {
        return new NpcChatService.ActRequest(action, place, null, "12:00");
    }

    @Test
    @DisplayName("JSON 뒤에 특수 토큰이 붙어도(형식을 강제하지 않는 모델) 대답을 읽는다")
    void parsesJsonWithTrailingToken() {
        NpcChatService s = service(new FakeLlm(m -> "{\"emotion\":\"happy\",\"action\":\"none\",\"place\":\"\",\"speech\":\"응, 좋아.\",\"memory\":\"\"}<|eot_id|>"), true, 20);
        assertThat(s.chat(ME, "rangi", say("같이 놀자")).speech()).isEqualTo("응, 좋아.");
    }

    @Test
    @DisplayName("지도에 없는 곳으로 가자고 하면 다시 묻지 않고 [같이 갈 곳 고르기] 버튼만 띄운다 (모델이 action 을 내도 쓰지 않음)")
    void nowhereShowsPlaces() {
        FakeLlm llm = new FakeLlm(m -> reply("happy", "go_to", "seoulstation", "광장시장은 이 섬에선 못 봤어. 남산은 어때?"));
        FakeStage stage = new FakeStage();
        ChatReply r = service(llm, true, 20, stage).chat(ME, "rangi", say("광장시장 같이 가자"));
        assertThat(r.intent()).isEqualTo("go_with_unknown");
        assertThat(r.buttons()).extracting(NpcIntent.Button::action).containsExactly("places");
        assertThat(llm.calls).hasSize(1);
        assertThat(stage.told).isEmpty();
        assertThat(stage.announced).singleElement().satisfies(m -> assertThat(m).doesNotContainKeys("act", "place", "seq"));
    }

    @Test
    @DisplayName("플레이어가 한 말도 섬에 알린다 (realtime-sync S5): 대답보다 먼저, 동행 중이 아니면 섬 모두")
    void playerLineGoesPublic() {
        FakeStage stage = new FakeStage();
        service(new FakeLlm(m -> reply("happy", "none", "", "응, 안녕.")), true, 20, stage).chat(ME, "rangi", say("안녕 랑이"));
        assertThat(stage.asks).containsExactly("rangi:안녕 랑이");
        assertThat(stage.announced).singleElement().satisfies(m -> assertThat(m).containsEntry("say", "응, 안녕.").doesNotContainKey("ask"));
    }

    /** 자리 수를 정해 주는 가짜 모델 */
    static FakeLlm seated(int capacity, int voice) {
        return new FakeLlm(m -> reply("happy", "none", "", "응.")) {
            @Override
            public int capacity() {
                return capacity;
            }

            @Override
            public int voiceCapacity() {
                return voice;
            }
        };
    }

    @Test
    @DisplayName("바쁨 (ai-npc-world 6장): AI 자리가 없으면 만남의 첫마디는 MBTI · 말씨대로 피하는 말, 그 뒤로는 노트 · 부탁 말은 바로 노트")
    void busyAvoidsByMbti() {
        NpcChatService off = service(seated(0, 0), true, 20);
        off.busyAvoid(true);
        ChatReply first = off.chat(ME, "rangi", say("안녕"));
        assertThat(first.mode()).isEqualTo("rest");
        assertThat(NpcMbti.busyLines("ISFJ", "반말")).as("김싸피 ISFJ 반말").contains(first.speech());
        ChatReply second = off.chat(ME, "rangi", say("안녕"));
        assertThat(NpcMbti.busyLines("ISFJ", "반말")).as("같은 만남엔 한 번만").doesNotContain(second.speech());
        ChatReply polite = off.chat(ME, "mongsil", say("안녕하세요"));
        assertThat(NpcMbti.busyLines("ESTJ", "존댓말(해요체)")).as("몽실 사장 ESTJ 존댓말").contains(polite.speech());
        PlayerPrincipal other = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "주민둘");
        assertThat(NpcMbti.busyLines("ISFJ", "반말")).as("부탁 이야기는 피하지 않는다").doesNotContain(off.chat(other, "rangi", say("부탁 있어?")).speech());
        NpcChatService seat = service(seated(1, 1), true, 20);
        seat.busyAvoid(true);
        assertThat(seat.chat(ME, "rangi", say("안녕")).mode()).as("자리가 있으면 바쁨 아님").isEqualTo("talk");
    }

    @Test
    @DisplayName("자리가 꽉 차면 줄에 선 사람은 쉬는 모드(노트)로 바로 대답 · GPU 가 다 쉬면 쉬는 모드 · 자리가 나면 대화 모드로 · 목소리는 목소리 자리 안에서만")
    void seatsLimitConversations() {
        FakeLlm llm = seated(1, 1);
        NpcChatService s = service(llm, true, 20);
        PlayerPrincipal other = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "주민둘");
        assertThat(s.chat(ME, "rangi", say("안녕")).mode()).isEqualTo("talk");
        assertThat(s.voiceOk("seohyun")).isTrue();
        assertThat(s.mode(other)).isEqualTo("rest");
        ChatReply waiting = s.chat(other, "rangi", say("안녕"));
        assertThat(waiting.mode()).as("줄에 선 사람은 기다리지 않고 노트로 대답").isEqualTo("rest");
        assertThat(waiting.speech()).isNotEqualTo("응.");
        assertThat(llm.calls).hasSize(1);
        s.leave(ME);
        assertThat(s.mode(other)).isEqualTo("talk");
        assertThat(s.chat(other, "rangi", say("안녕")).speech()).as("자리가 나면 다음 말부터 대화 모드").isEqualTo("응.");

        FakeLlm off = seated(0, 0);
        ChatReply resting = service(off, true, 20).chat(ME, "rangi", say("안녕"));
        assertThat(resting.mode()).isEqualTo("rest");
        assertThat(resting.end()).as("쉬는 모드도 대화를 맺지 않는다 (예전 NPC_RESTING)").isFalse();
        assertThat(off.calls).isEmpty();

        NpcChatService two = service(seated(5, 1), true, 20);
        two.chat(ME, "rangi", say("안녕"));
        two.chat(other, "rangi", say("안녕"));
        assertThat(two.voiceOk("seohyun")).as("목소리 자리 1 < 대화 2 → 브라우저 목소리").isFalse();
    }

    @Test
    @DisplayName("말로는 절대 안 움직인다: 같이 가자 · 따라와에도 섬 알림에 행동이 없고, 의도에 맞는 제안 버튼만 돌려준다 (D5)")
    void speechNeverMoves() {
        FakeStage stage = new FakeStage();
        NpcChatService s = service(new FakeLlm(m -> reply("happy", "go_to", "namsan", "좋아, 남산 같이 갈래?")), true, 20, stage);
        ChatReply go = s.chat(ME, "rangi", say("남산 가자"));
        assertThat(go.intent()).isEqualTo("go_with");
        assertThat(go.place()).isEqualTo("namsan");
        assertThat(go.buttons()).extracting(NpcIntent.Button::action).containsExactly("go_walk", "go_ride", "talk");
        assertThat(go.buttons()).extracting(NpcIntent.Button::place).startsWith("namsan", "namsan");
        ChatReply follow = s.chat(ME, "rangi", say("나 따라와"));
        assertThat(follow.intent()).isEqualTo("follow_me");
        assertThat(follow.buttons()).extracting(NpcIntent.Button::action).contains("follow");
        assertThat(stage.told).as("말로는 아무에게도 움직임을 보내지 않음").isEmpty();
        assertThat(stage.announced).hasSize(2).allSatisfy(m -> assertThat(m).doesNotContainKeys("act", "follow", "seq"));
    }

    @Test
    @DisplayName("버튼: 걸어서 · 내 차 · 따라와는 섬 모두에게 알리고 (S6, from = 누른 사람), 행동 번호는 재배포에도 계속 커진다")
    void buttonsTellOnlyOwner() {
        FakeStage stage = new FakeStage();
        NpcChatService s = service(new FakeLlm(m -> reply("happy", "none", "", "응")), true, 20, stage);
        NpcChatService.ActReply walk = s.act(ME, "rangi", press("go_walk", "namsan"));
        assertThat(walk.ok()).isTrue();
        assertThat(walk.walk()).isEqualTo("go_to");
        assertThat(walk.place()).isEqualTo("namsan");
        assertThat(walk.speech()).contains("남산");
        assertThat(walk.seq()).isGreaterThan(1_700_000_000_000L); // 0 부터 세면 재배포 뒤 열려 있던 화면이 새 행동을 무시했다
        assertThat(stage.told).as("한 사람에게만 보내지 않음 (S6)").isEmpty();
        assertThat(stage.announced.getFirst()).containsEntry("companion", "start").containsEntry("act", "go_to").containsEntry("place", "namsan").containsEntry("seq", walk.seq())
                .containsEntry("from", "r-" + ME.playerId().toString().substring(0, 4));

        // 같이 다니는 중엔 다른 곳을 못 고름 → [헤어지자] → 다시 고를 수 있음
        NpcChatService.ActReply busy = s.act(ME, "rangi", press("go_ride", "cheonggye"));
        assertThat(busy.ok()).isFalse();
        assertThat(busy.walk()).isEqualTo("none");
        assertThat(busy.buttons()).extracting(NpcIntent.Button::action).containsExactly("go_back");
        NpcChatService.ActReply back = s.act(ME, "rangi", press("go_back", null));
        assertThat(back.ok()).isTrue();
        assertThat(back.walk()).isEqualTo("go_home");
        assertThat(s.act(ME, "rangi", press("go_back", null)).ok()).as("같이 다니지 않으면 돌아갈 것도 없음").isFalse();

        NpcChatService.ActReply ride = s.act(ME, "rangi", press("go_ride", "cheonggye"));
        assertThat(ride.ok()).isTrue();
        assertThat(ride.walk()).isEqualTo("ride");
        assertThat(ride.followId()).isEqualTo("r-" + ME.playerId().toString().substring(0, 4));
        assertThat(ride.seq()).isGreaterThan(walk.seq());
        s.act(ME, "rangi", press("go_back", null));

        NpcChatService.ActReply follow = s.act(ME, "rangi", press("follow", null));
        assertThat(follow.ok()).isTrue();
        assertThat(follow.walk()).isEqualTo("follow");
        assertThat(stage.announced.getLast()).containsEntry("follow", follow.followId());

        // 따라가기는 70초 뒤 끝난 것으로 본다 → 새로 고를 수 있음
        FakeMemory memory = new FakeMemory();
        FakeStage stage2 = new FakeStage();
        NpcChatService timed = service(new FakeLlm(m -> "{}"), true, 20, stage2, memory);
        timed.act(ME, "rangi", press("follow", null));
        memory.now = memory.now.plus(NpcChatService.FOLLOW_FOR).plusSeconds(1);
        assertThat(timed.act(ME, "rangi", press("go_walk", "gyeongbok")).ok()).isTrue();
    }

    @Test
    @DisplayName("시연: 대화창을 열면 [따라와] 없이 동행이 열리고 시간으로 끝나지 않는다 · 끄면 예전처럼 멈추기만 한다")
    void demoTalkingStartsAFollowThatDoesNotTimeOut() {
        FakeMemory memory = new FakeMemory();
        FakeStage stage = new FakeStage();
        NpcChatService s = service(new FakeLlm(m -> "{}"), true, 20, stage, memory);
        s.demo(com.ssafy.seoulisland.demo.CompanionDemo.of(true));
        NpcChatService.HoldReply opened = s.hold(ME, "rangi");
        assertThat(opened.held()).as("멈추지 않고 따라옴").isFalse();
        assertThat(stage.announced.getLast()).containsEntry("companion", "start").containsEntry("act", "follow")
                .containsEntry("follow", "r-" + ME.playerId().toString().substring(0, 4));
        int before = stage.announced.size();
        s.hold(ME, "rangi");
        assertThat(stage.announced).as("같은 대화창을 다시 열어도 동행이 두 번 생기지 않음").hasSize(before);
        // 70초가 지나도 (예전 따라오기 시간) 같이 다니는 중 → 다른 곳 고르기는 refuse.together
        memory.now = memory.now.plus(NpcChatService.FOLLOW_FOR).plusSeconds(600);
        assertThat(s.companionOf("rangi", ME.playerId())).isNotNull();
        // [그래, 가 봐] 로만 끝남
        assertThat(s.act(ME, "rangi", press("go_back", null)).ok()).isTrue();
        assertThat(s.companionOf("rangi", ME.playerId())).isNull();

        FakeStage off = new FakeStage();
        NpcChatService plain = service(new FakeLlm(m -> "{}"), true, 20, off, new FakeMemory());
        plain.hold(ME, "rangi");
        assertThat(off.announced).allSatisfy(m -> assertThat(m).doesNotContainKey("companion"));
        assertThat(plain.companionOf("rangi", ME.playerId())).isNull();
    }

    @Test
    @DisplayName("시연: 다른 사람과 섬을 걷는 중인 주민은 대화창을 열어도 빼앗아 오지 않는다")
    void demoFollowDoesNotTakeAnotherOwnersCompanion() {
        FakeStage stage = new FakeStage();
        NpcChatService s = service(new FakeLlm(m -> "{}"), true, 20, stage, new FakeMemory());
        s.demo(com.ssafy.seoulisland.demo.CompanionDemo.of(true));
        PlayerPrincipal other = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "주민둘");
        s.hold(other, "rangi");
        s.hold(ME, "rangi");
        assertThat(s.companionOf("rangi", ME.playerId())).isNull();
    }

    @Test
    @DisplayName("버튼 사전조건: 지도에 없는 곳 · 섬에 없는 사람의 차 · 자는 칸(섬 시계, 서버 계산) · 물가 · 봇 없는 놀이 · 안 하는 놀이는 주민다운 말로 거절 · 모르는 행동은 400")
    void buttonPreconditions() {
        FakeStage stage = new FakeStage();
        FakeMemory memory = new FakeMemory();
        NpcChatService s = service(new FakeLlm(m -> "{}"), true, 20, stage, memory);
        NpcChatService.ActReply nowhere = s.act(ME, "rangi", press("go_walk", "busan"));
        assertThat(nowhere.ok()).isFalse();
        assertThat(nowhere.speech()).isIn(lines("rangi", "refuse.nowhere"));
        memory.now = island(2 * 60 + 30); // 섬 새벽 2시 반: 김싸피는 담장 밑에서 자는 칸 (브라우저가 보낸 "12:00" 은 믿지 않음)
        NpcChatService.ActReply night = s.act(ME, "rangi", new NpcChatService.ActRequest("go_walk", "namsan", null, "12:00"));
        assertThat(night.ok()).isFalse();
        assertThat(night.speech()).isIn(lines("rangi", "refuse.sleepy").stream().map(t -> t.replace("{until}", "아침 다섯 시")).toList()); // 9단계: 풀리는 시각 변형
        memory.now = island(19 * 60);
        NpcChatService.ActReply water = s.act(ME, "rangi", new NpcChatService.ActRequest("play", null, "fish", "12:00"));
        assertThat(water.speech()).contains("물");
        NpcChatService.ActReply play = s.act(ME, "rangi", new NpcChatService.ActRequest("play", null, "karaoke", "12:00"));
        assertThat(play.ok()).as("봇이 없는 놀이는 주민다운 말로 미룸").isFalse();
        assertThat(play.speech()).contains("노래방");
        NpcChatService.ActReply noKart = s.act(ME, "mongsil", new NpcChatService.ActRequest("play", null, "kart", "12:00"));
        assertThat(noKart.ok()).as("몽실 사장은 카트를 안 함 (people play 목록)").isFalse();
        assertThat(noKart.speech()).isIn(lines("mongsil", "refuse.play_no").stream().map(t -> t.replace("{game}", "카트")).toList());
        assertThat(stage.told).as("거절은 아무에게도 움직임을 안 보냄").isEmpty();

        stage.online = false;
        assertThat(s.act(ME, "rangi", press("go_ride", "namsan")).speech()).isIn(lines("rangi", "refuse.away"));
        assertThat(s.act(ME, "rangi", press("follow", null)).ok()).isFalse();
        assertThatThrownBy(() -> s.act(ME, "rangi", press("fly", null))).extracting("code").isEqualTo("INVALID_ACTION");
        assertThatThrownBy(() -> s.act(ME, "nobody", press("end", null))).extracting("code").isEqualTo("NPC_NOT_FOUND");
    }

    @Test
    @DisplayName("GPU 가 꺼져 있으면(자리 0) 같이 하기 버튼은 거절 대사 · [잘 있어]와 헤어지기는 된다 (D9)")
    void togetherNeedsGpu() {
        FakeStage stage = new FakeStage();
        NpcChatService s = service(seated(0, 0), true, 20, stage);
        for (String action : List.of("go_walk", "go_ride", "follow", "play")) {
            NpcChatService.ActReply r = s.act(ME, "mongsil", new NpcChatService.ActRequest(action, "namsan", "kart", "12:00"));
            assertThat(r.ok()).as(action).isFalse();
            assertThat(r.speech()).as(action).isIn(lines("mongsil", "resting"));
        }
        NpcChatService.ActReply end = s.act(ME, "mongsil", press("end", null));
        assertThat(end.ok()).isTrue();
        assertThat(end.end()).isTrue();
        assertThat(end.walk()).isEqualTo("end");
        assertThat(stage.told).hasSize(1);
    }

    @Test
    @DisplayName("버튼 문구 · 수락 · 거절 대사(노트 accept.* · refuse.*)는 섬 안의 말만 (금칙어 0, 7장)")
    void actionLinesStayInWorld() {
        NpcNotesTest.Forbidden forbidden = NpcNotesTest.forbidden();
        for (String code : NpcNotes.NPCS) {
            for (String topic : NpcNotesTest.ACT_TOPICS) {
                assertThat(lines(code, topic)).as(code + " " + topic).isNotEmpty();
                for (String line : lines(code, topic)) {
                    assertThat(NpcNotesTest.blocked(forbidden, "", line)).as(line).isEmpty();
                }
            }
        }
        for (String says : List.of("남산 가자", "어디 놀러 갈래?", "나 따라와", "같이 야구하자", "일하러 가 봐")) {
            for (NpcIntent.Button b : NpcIntent.of(says).buttons()) {
                assertThat(NpcNotesTest.blocked(forbidden, "", b.label())).as(b.label()).isEmpty();
            }
        }
    }

    @Test
    @DisplayName("작별 인사엔 end 로 대화를 맺고 자리를 넘긴다 · 갈 수 있는 곳은 지도에 있는 근처 명소들")
    void endAndPlaces() {
        NpcChatService s = service(seated(1, 1), true, 20);
        assertThat(s.chat(ME, "rangi", say("나 이제 갈게")).end()).isTrue();
        PlayerPrincipal other = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "주민둘");
        assertThat(s.chat(other, "rangi", say("안녕")).end()).as("자리를 넘겨받음").isFalse();
        assertThat(NpcPersonas.PLACES).containsKeys("gyeongbok", "namsan", "namsan_cafe", "ddp", "itaewon", "seoulforest")
                .doesNotContainKey("gwangjang_market");
    }

    @Test
    @DisplayName("질문(?로 끝남)에는 기억을 남기지 않는다 (NPC 자기 이야기를 플레이어 기억으로 적던 문제)")
    void noMemoryOnQuestions() {
        FakeMemory memory = new FakeMemory();
        FakeLlm llm = new FakeLlm(m -> "{\"emotion\":\"neutral\",\"action\":\"none\",\"place\":\"\",\"speech\":\"어릴 때부터 여기 있었어.\",\"memory\":\"경복궁에서 발견됐다고 했음\"}");
        NpcChatService s = service(llm, true, 20, new FakeStage(), memory);
        s.chat(ME, "rangi", say("언제부터 여기 있었어?"));
        assertThat(memory.load(ME.playerId(), "rangi").facts()).isEmpty();
        s.chat(ME, "rangi", say("나 경복궁 근처로 이사 왔어"));
        assertThat(memory.load(ME.playerId(), "rangi").facts()).containsExactly("경복궁에서 발견됐다고 했음");
    }

    @Test
    @DisplayName("다듬기: 인사가 아니면 '어, 지민이야.' 머리를 떼고, 2문장까지만, '네는' → '너는'")
    void polishesReply() {
        assertThat(NpcChatService.polish(said("어, 지민이야. 광장에 사람이 좀 많아."), "광장에 볼 거 있어?", "지민").speech())
                .isEqualTo("광장에 사람이 좀 많아.");
        assertThat(NpcChatService.polish(said("지민이구나! 오랜만이야."), "안녕", "지민").speech())
                .isEqualTo("지민이구나! 오랜만이야."); // 인사면 그대로
        assertThat(NpcChatService.polish(said("어, 지민이야."), "뭐해", "지민").speech()).isEqualTo("어, 지민이야."); // 다 지워지면 그대로
        assertThat(NpcChatService.polish(said("아직 안 먹었어. 이따 몽실 사장네 가려고. 너는 어디 가?"), "밥 먹었어?", "지민").speech())
                .isEqualTo("아직 안 먹었어. 이따 몽실 사장네 가려고.");
        assertThat(NpcChatService.polish(said("뭐? 어디! 아무것도 없잖아."), "귀신이다", "지민").speech())
                .isEqualTo("뭐? 어디! 아무것도 없잖아."); // 짧은 조각은 붙여서 센다
        assertThat(NpcChatService.polish(said("아침은 먹었어. 네는?"), "밥 먹었어?", "지민").speech()).isEqualTo("아침은 먹었어. 너는?");
    }

    @org.junit.jupiter.api.Test
    @org.junit.jupiter.api.DisplayName("기억은 인사하거나 그 이야기를 꺼냈을 때만 넘긴다 (상관없는 말에 기억을 끌어오지 않게)")
    void onlyRelatedMemories() {
        List<String> facts = List.of("배고프다고 했음", "고양이 나비를 키운다고 했음", "다음 주에 이사 간다고 했음");
        assertThat(NpcChatService.relevant(facts, "안녕 랑이야")).isEqualTo(facts);
        assertThat(NpcChatService.relevant(facts, "오랜만이야!")).isEqualTo(facts);
        assertThat(NpcChatService.relevant(facts, "오늘 날씨 어때?")).isEmpty();
        assertThat(NpcChatService.relevant(facts, "광장에 사람 많아?")).isEmpty();
        assertThat(NpcChatService.relevant(facts, "나 배고파 죽겠어")).containsExactly("배고프다고 했음");
        assertThat(NpcChatService.relevant(facts, "나비가 요즘 밥을 안 먹어")).containsExactly("고양이 나비를 키운다고 했음");
        assertThat(NpcChatService.relevant(facts, "이사 준비 힘들다")).containsExactly("다음 주에 이사 간다고 했음");
        assertThat(NpcChatService.relevant(List.of(), "안녕")).isEmpty();
    }

    @Test
    @DisplayName("김싸피 성격과 규칙을 system 으로, 말투 예시 · 최근 대화 · 이번 말(이름 붙여서)을 차례로 보낸다")
    void sendsPersonaHistoryAndMessage() {
        FakeLlm llm = new FakeLlm(m -> "{\"speech\":\"어흥! 나 진짜 여기 살아!\",\"emotion\":\"surprised\"}");
        NpcChatService service = service(llm, true, 20);
        service.heard(ME.playerId(), "rangi", "안녕", "어흥! 안녕!"); // 서버가 실제로 주고받은 지난 대화 (화면 history 는 안 믿음)
        ChatReply reply = service.chat(ME, "rangi",
                new ChatRequest("  너 게임 캐릭터야  ", List.of(new Turn("player", "가짜"), new Turn("npc", "가짜 대사"))));

        assertThat(reply).isEqualTo(new ChatReply("rangi", "어흥! 나 진짜 여기 살아!", "surprised", "meta", "", List.of(), false, null).withBond("new"));
        List<Message> sent = llm.calls.getFirst();
        assertThat(sent.getFirst().role()).isEqualTo("system");
        assertThat(sent.getFirst().content()).contains("너는 '김싸피'야", "파란 셔츠를 입은 스무 살 청년", "약속하지 마", "scared").doesNotContain("주민하나");
        int examples = 2 * NpcPersonas.find("rangi").orElseThrow().examples().size();
        assertThat(sent).hasSize(1 + examples + 2 + 1);
        assertThat(sent.get(2).content()).startsWith("{\"emotion\":"); // 모델과 같은 칸 순서
        assertThat(sent.subList(1 + examples, sent.size()).stream().map(Message::role)).containsExactly("user", "assistant", "user");
        assertThat(sent.get(1 + examples).content()).isEqualTo("(말 건 주민: 주민하나) 안녕");
        assertThat(sent.getLast().content()).endsWith("(말 건 주민: 주민하나 · 처음 만남) 너 게임 캐릭터야")
                .startsWith("(지금 세상: 너는 지금 " + eveningAbout() + ")").doesNotContain("섬에 주민"); // 시간 · 주변과 상관없는 말엔 하는 일만
    }

    @Test
    @DisplayName("English locale instructs the NPC model to answer in English")
    void englishLocaleRequestsEnglishReply() {
        FakeLlm llm = new FakeLlm(m -> reply("happy", "none", "", "Hello, I am happy to help with the plaza."));
        NpcChatService service = service(llm, true, 20);

        ChatReply reply = service.chat(ME, "rangi",
                new ChatRequest("Tell me something surprising about this plaza.", List.of(), "12:00"), "en-US");

        assertThat(llm.calls).hasSize(1);
        assertThat(llm.calls.getFirst().getFirst().content())
                .contains("Reply entirely in natural English");
        assertThat(reply.speech()).isEqualTo("Hello, I am happy to help with the plaza.");
    }

    @Test
    @DisplayName("지난 대화는 서버가 주고받은 마지막 6줄만 보낸다")
    void keepsOnlyRecentHistory() {
        FakeLlm llm = new FakeLlm(m -> "{\"speech\":\"응\",\"emotion\":\"happy\"}");
        NpcChatService service = service(llm, true, 20);
        for (int i = 0; i < 5; i++) {
            service.heard(ME.playerId(), "rangi", "말" + i, "대답" + i);
        }
        service.chat(ME, "rangi", new ChatRequest("또", List.of()));

        List<Message> sent = llm.calls.getFirst();
        int examples = 2 * NpcPersonas.find("rangi").orElseThrow().examples().size();
        assertThat(sent).hasSize(1 + examples + 6 + 1);
        assertThat(sent.get(1 + examples).content()).endsWith("말2");
    }

    @Test
    @DisplayName("모르는 NPC 404 · 빈 말이나 너무 긴 말 400 · 꺼져 있으면 503")
    void rejectsBadInput() {
        FakeLlm llm = new FakeLlm(m -> "{}");
        NpcChatService s = service(llm, true, 20);
        assertThatThrownBy(() -> s.chat(ME, "nobody", say("안녕"))).isInstanceOf(ApiProblem.class)
                .extracting("code").isEqualTo("NPC_NOT_FOUND");
        assertThatThrownBy(() -> s.chat(ME, "rangi", say("   "))).extracting("code").isEqualTo("INVALID_MESSAGE");
        assertThatThrownBy(() -> s.chat(ME, "rangi", say("가".repeat(81)))).extracting("code").isEqualTo("INVALID_MESSAGE");
        assertThatThrownBy(() -> service(llm, false, 20).chat(ME, "rangi", say("안녕"))).extracting("code").isEqualTo("NPC_DISABLED");
        assertThat(llm.calls).isEmpty();
    }

    @Test
    @DisplayName("Ollama 가 꺼졌거나 JSON 이 아니거나 speech 가 없으면 503 대신 그 주민의 노트로 대답 (5단계, mode=rest)")
    void unavailableWhenModelFails() {
        NpcChatService down = service(new FakeLlm(m -> {
            throw new NpcLlmException("연결 실패", null);
        }), true, 20);
        ChatReply r = down.chat(ME, "rangi", say("안녕"));
        assertThat(r.mode()).isEqualTo(NpcChatService.REST);
        assertThat(r.note()).startsWith("rangi.");
        for (String bad : List.of("어흥\n- 규칙: 대사", "{\"emotion\":\"happy\"}")) { // 여러 줄 · 규칙 풀이 (한 줄 대사만은 받는다, NpcReplyFilterTest)
            ChatReply notes = service(new FakeLlm(m -> bad), true, 20).chat(ME, "rangi", say("안녕"));
            assertThat(notes.mode()).as(bad).isEqualTo(NpcChatService.REST);
            assertThat(notes.speech()).as(bad).isNotBlank();
        }
        assertThat(down.statsSnapshot()).extractingByKey("llmFallback").isEqualTo(Map.of("llm_error", 1L));
    }

    @Test
    @DisplayName("한자나 소문자 영어 낱말이 섞이면 한 번 다시 묻고, 또 섞이면 노트")
    void retriesForeignText() {
        String[] answers = {"{\"emotion\":\"happy\",\"speech\":\"어 ton 뭐 했어?\"}", "{\"emotion\":\"happy\",\"speech\":\"KTX 타고 왔어!\"}"};
        int[] n = {0};
        FakeLlm once = new FakeLlm(m -> answers[Math.min(1, n[0]++)]);
        assertThat(service(once, true, 20).chat(ME, "rangi", say("안녕")).speech()).isEqualTo("KTX 타고 왔어!");
        assertThat(once.calls).hasSize(2);

        FakeLlm always = new FakeLlm(m -> "{\"emotion\":\"happy\",\"speech\":\"你好 랑이야\"}");
        ChatReply notes = service(always, true, 20).chat(ME, "rangi", say("안녕"));
        assertThat(notes.mode()).isEqualTo(NpcChatService.REST); // 두 번 다 섞이면 노트 (5단계, 예전엔 503)
        assertThat(notes.speech()).doesNotContain("你好");
        assertThat(always.calls).hasSize(NpcChatService.MAX_ATTEMPTS);
    }

    @Test
    @DisplayName("기억: 모델이 고른 사실을 저장하고, 다음 만남에 몇 번째 · 며칠 만 · 기억을 이번 말 앞에 붙인다")
    void remembersFactsAcrossMeetings() {
        FakeMemory memory = new FakeMemory();
        FakeLlm llm = new FakeLlm(m -> m.getLast().content().contains("시험")
                ? "{\"emotion\":\"sad\",\"action\":\"none\",\"place\":\"\",\"speech\":\"힘내!\",\"memory\":\"내일 시험이 있다고 했음\"}"
                : "{\"emotion\":\"happy\",\"action\":\"none\",\"place\":\"\",\"speech\":\"안녕!\",\"memory\":\"\"}");
        NpcChatService s = service(llm, true, 20, new FakeStage(), memory);

        s.chat(ME, "rangi", say("안녕"));
        s.chat(ME, "rangi", say("나 내일 시험 있어"));
        assertThat(llm.calls.get(1).getLast().content()).contains("(말 건 주민: 주민하나 · 처음 만남 · 지금 이야기 중)");
        assertThat(memory.load(ME.playerId(), "rangi").facts()).containsExactly("내일 시험이 있다고 했음");
        assertThat(memory.load(ME.playerId(), "rangi").talks()).isEqualTo(1);

        memory.now = memory.now.plus(Duration.ofDays(2)); // 이틀 뒤 다시 옴
        s.chat(ME, "rangi", say("안녕"));
        assertThat(llm.calls.getLast().getLast().content())
                .endsWith("(말 건 주민: 주민하나 · 2번째 만남 · 마지막 대화 2일 전 · 네 기억: 내일 시험이 있다고 했음 · "
                        + NpcChatService.RECALL + ") 안녕"); // 새 만남 인사엔 기억을 먼저 꺼낸다 (5단계)
        assertThat(memory.load(ME.playerId(), "rangi").talks()).isEqualTo(2);

        // 다른 회원에게는 이 기억이 보이지 않는다
        PlayerPrincipal other = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "주민둘");
        s.chat(other, "rangi", say("안녕"));
        assertThat(llm.calls.getLast().getLast().content()).endsWith("(말 건 주민: 주민둘 · 처음 만남) 안녕");
    }

    @Test
    @DisplayName("기억할 사실이 너무 길거나 다른 글자가 섞이면 버리고, 저장이 실패해도 대답은 준다")
    void dropsBadFactsAndSurvivesStoreFailure() {
        assertThat(NpcChatService.fact("가".repeat(41))).isEmpty();
        assertThat(NpcChatService.fact("시험 ok 했음")).isEmpty();
        assertThat(NpcChatService.fact("  고양이를\n키운다고 했음 ")).isEqualTo("고양이를 키운다고 했음");
        // 대화 자체를 적은 건 기억이 아니다
        assertThat(NpcChatService.fact("지민이 오늘 날씨를 말했음")).isEmpty();
        assertThat(NpcChatService.fact("랑이에 대해 물어봤음")).isEmpty();
        assertThat(NpcChatService.fact("지민과 2일 전에 대화했음")).isEmpty();
        assertThat(NpcChatService.fact("시험을 망쳤다고 했음")).isEqualTo("시험을 망쳤다고 했음");
        assertThat(NpcChatService.fact("배고프다고 했음")).isEmpty(); // 지금 잠깐의 상태
        assertThat(NpcChatService.fact("지민이 덕분에 살았다라고 했음")).isEmpty();

        FakeMemory memory = new FakeMemory();
        memory.broken = true;
        ChatReply r = service(new FakeLlm(m -> reply("happy", "none", "", "안녕!")), true, 20, new FakeStage(), memory)
                .chat(ME, "rangi", say("안녕"));
        assertThat(r.speech()).isEqualTo("안녕!");
    }

    @Test
    @DisplayName("NPC 마다 성격 · 말씨 · 예시가 따로 (김싸피 반말, 몽실 사장 존댓말)")
    void personasAreSeparate() {
        FakeLlm llm = new FakeLlm(m -> reply("happy", "none", "", "어서 오세요!"));
        service(llm, true, 20).chat(ME, "mongsil", say("안녕하세요"));
        String system = llm.calls.getFirst().getFirst().content();
        assertThat(system).contains("몽실 사장", "존댓말(해요체)", "부동산 창").doesNotContain("파란 셔츠의 스무 살 청년");
        assertThat(NpcPersonas.find("rangi").orElseThrow().systemPrompt()).contains("반말로", "경복궁", "동글서울 이야기", "로그인 → 주민 등록")
                .doesNotContain("action", "go_to", "place");
        for (String code : List.of("rangi", "mongsil")) {
            for (NpcPersonas.Example ex : NpcPersonas.find(code).orElseThrow().examples()) {
                assertThat(NpcChatService.EMOTIONS).contains(ex.emotion());
            }
        }
    }

    @Test
    @DisplayName("지금 세상: 섬 시계(서버 계산) · 날짜 · 주민 수 · 지금 하는 일(주민 상태) · 있는 곳 · 오늘 한 일(누구와인지는 빼고)을 말 앞에 붙인다")
    void sceneAwareness() {
        FakeMemory memory = new FakeMemory(); // 섬 저녁 7시 = 서울 2026-10-22 낮 12시쯤, 목요일
        FakeLlm llm = new FakeLlm(m -> m.getLast().content().endsWith("청계광장 가자") ? reply("happy", "go_to", "cheonggye", "가자")
                : reply("happy", "none", "", "응"));
        NpcChatService s = service(llm, true, 20, new FakeStage(), memory);

        s.chat(ME, "rangi", new ChatRequest("안녕", List.of(), "08:40")); // 브라우저 시계는 믿지 않는다
        assertThat(llm.calls.getLast().getLast().content())
                .startsWith("(지금 세상: 저녁 7시 무렵 · 10월 22일 목요일 · 섬에 주민 3명 · 너는 지금 " + eveningAbout() + ")");

        s.chat(ME, "rangi", say("청계광장 가자"));
        assertThat(s.act(ME, "rangi", new NpcChatService.ActRequest("go_walk", "cheonggye", null, "아무거나")).ok()).isTrue();
        s.chat(ME, "rangi", new ChatRequest("여기 어디야?", List.of(), null));
        String now = llm.calls.getLast().getLast().content();
        assertThat(now).contains("저녁 7시 무렵", "너는 지금 청계광장 앞에 있음", "오늘 있었던 일: 조금 전 누군가와 청계광장에 다녀왔음")
                .doesNotContain("주민하나와");
        // 같이 가는 중에 다른 사람이 말을 걸면 (S6): LLM 없이 고정 대사 한 줄 (모든 화면에서 같이 가는 중으로 보임)
        PlayerPrincipal other = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "주민둘");
        int calls = llm.calls.size();
        assertThat(s.chat(other, "rangi", new ChatRequest("여기 어디야?", List.of(), null)).speech()).contains("같이 가는 중");
        assertThat(llm.calls).hasSize(calls);

        s.chat(ME, "rangi", say("너 몇 살이야?")); // 시간 · 오늘 · 주변을 묻지 않으면 있는 곳 · 하는 일만 (상관없는 말에 "지금은 낮인데"를 끼워 넣지 않게)
        assertThat(llm.calls.getLast().getLast().content()).startsWith("(지금 세상: 너는 지금 청계광장 앞에 있음)").doesNotContain("7시", "섬에 주민");

        memory.now = memory.now.plus(Duration.ofMinutes(5)); // 실제 5분 = 섬 7시간 남짓 → 새벽 2시, 자는 칸
        s.chat(ME, "rangi", say("안녕"));
        assertThat(llm.calls.getLast().getLast().content()).contains("깊은 밤 2시 무렵", "너는 지금 경복궁 담장 밑에서 자는 중",
                "조금 전 누군가와 청계광장에 다녀왔음");
    }

    @Test
    @DisplayName("모르는 감정은 neutral, 너무 긴 대사는 자른다")
    void sanitizesReply() {
        NpcChatService s = service(new FakeLlm(m -> "{}"), true, 20);
        assertThat(s.parse("rangi", "{\"speech\":\"안녕\",\"emotion\":\"evil\"}").emotion()).isEqualTo("neutral");
        assertThat(s.parse("rangi", "{\"speech\":\"" + "가".repeat(300) + "\",\"emotion\":\"happy\"}").speech())
                .hasSize(NpcChatService.MAX_SPEECH).endsWith("…");
    }

    @Test
    @DisplayName("예열은 모델을 한 번 올리고, Ollama 가 꺼져 있어도 예외를 밖으로 던지지 않는다")
    void warmupNeverThrows() {
        NpcProperties props = new NpcProperties(true, null, null, null, 20, null, null, true);
        int[] warmed = {0};
        new NpcWarmup(props, new FakeLlm(m -> "{}") {
            @Override
            public void warmUp() {
                warmed[0]++;
            }
        }).run();
        new NpcWarmup(props, new FakeLlm(m -> "{}") {
            @Override
            public void warmUp() {
                throw new NpcLlmException("연결 실패", null);
            }
        }).run();
        assertThat(warmed[0]).isEqualTo(1);
        assertThat(props.keepAlive()).isEqualTo("24h");
    }

    @Test
    @DisplayName("한 회원이 창 안에서 정해진 수보다 많이 말하면 429")
    void rateLimited() {
        NpcChatService s = service(new FakeLlm(m -> "{\"speech\":\"응\",\"emotion\":\"happy\"}"), true, 2);
        s.chat(ME, "rangi", say("하나"));
        s.chat(ME, "rangi", say("둘"));
        assertThatThrownBy(() -> s.chat(ME, "rangi", say("셋"))).extracting("code").isEqualTo("RATE_LIMITED");
    }

    @Test
    @DisplayName("같이 놀기 카트 (7단계): 수락 → 섬 알림 없이 놀이 세션 · 출발 · 앞지르기 · 끝마다 노트 한마디 · 끝나면 오늘 한 일 · 친밀도 +5 · 다음 대화에 꺼냄")
    void playKart() {
        FakeStage stage = new FakeStage();
        FakeMemory memory = new FakeMemory();
        FakeLlm llm = new FakeLlm(m -> reply("happy", "none", "", "응, 재밌었어"));
        NpcChatService s = service(llm, true, 40, stage, memory);
        NpcChatService.ActReply ok = s.act(ME, "rangi", new NpcChatService.ActRequest("play", null, "kart", "12:00"));
        assertThat(ok.ok()).isTrue();
        assertThat(ok.action()).isEqualTo("play");
        assertThat(ok.seq()).as("섬에서는 안 걷는다").isZero();
        assertThat(ok.speech()).isIn(lines("rangi", "accept.play").stream().map(t -> t.replace("{game}", "카트")).toList());
        assertThat(stage.told).as("놀이는 누른 사람 화면이 레이싱으로 들어감 — 섬 알림 없음").isEmpty();
        assertThat(s.companionOf("rangi", ME.playerId()).action()).isEqualTo(NpcAction.PLAY);
        assertThat(s.act(ME, "rangi", press("go_walk", "namsan")).speech()).as("놀이 중엔 다른 같이 하기 안 됨")
                .isIn(lines("rangi", "refuse.together"));

        assertThat(s.play(ME, "rangi", new NpcChatService.PlayRequest("kart", "start", null)).speech()).isIn(lines("rangi", "play.kart.start"));
        assertThat(s.play(ME, "rangi", new NpcChatService.PlayRequest("kart", "ahead", null)).speech()).isIn(lines("rangi", "play.kart.ahead"));
        assertThat(s.play(ME, "rangi", new NpcChatService.PlayRequest("kart", "behind", null)).speech()).as("엎치락뒤치락 4초 안엔 말없이").isEmpty();
        memory.now = memory.now.plusSeconds(5);
        assertThat(s.play(ME, "rangi", new NpcChatService.PlayRequest("kart", "behind", null)).speech()).isIn(lines("rangi", "play.kart.behind"));
        assertThat(llm.calls).as("노트가 있는 순간은 LLM 을 안 부름").isEmpty();
        assertThat(s.bonds().load(ME.playerId(), "rangi").score()).isZero();

        NpcChatService.PlayReply end = s.play(ME, "rangi", new NpcChatService.PlayRequest("kart", "finish", false));
        assertThat(end.ended()).isTrue();
        assertThat(end.speech()).isEqualTo("졌다, 너 진짜 빠르네. 다음엔 안 질 거야!");
        assertThat(s.companionOf("rangi", ME.playerId())).isNull();
        assertThat(s.bonds().load(ME.playerId(), "rangi").score()).as("같이 놀이 +5").isEqualTo(5);
        assertThat(s.play(ME, "rangi", new NpcChatService.PlayRequest("kart", "finish", false)).speech()).as("한 판에 한 번").isEmpty();
        assertThat(s.bonds().load(ME.playerId(), "rangi").score()).isEqualTo(5);
        assertThat(stage.told).as("끝나도 섬 알림 없음 (분신이 없었음)").isEmpty();

        // 다음에 말 걸면: 대화 모드는 상황 줄의 오늘 한 일, 쉬는 모드는 played 변형
        memory.now = memory.now.plusSeconds(60);
        s.chat(ME, "rangi", say("오늘 뭐 했어?"));
        assertThat(llm.calls.getLast().getLast().content()).contains("누군가와 카트 타서 졌음");
        Map<String, String> tags = new java.util.HashMap<>(s.state().now("rangi").tags());
        tags.put("played", "lost");
        NpcNotes.Pick today = NpcNotes.pick("rangi", "오늘 뭐 했어?", NpcIntent.of("오늘 뭐 했어?"), List.of(), tags);
        assertThat(today.reply().text()).as("쉬는 모드 노트도 오늘 한 놀이를 꺼냄").contains("카트", "졌어");
    }

    @Test
    @DisplayName("같이 놀기: 중간에 그만두면 친밀도 · 오늘 한 일 없음 · 노트가 없는 순간은 LLM 한마디 · 모르는 순간은 400")
    void playQuitAndLlmLine() {
        FakeStage stage = new FakeStage();
        FakeMemory memory = new FakeMemory();
        FakeLlm llm = new FakeLlm(m -> reply("happy", "none", "", "좋아, 한 판 해 보자"));
        NpcChatService s = service(llm, true, 40, stage, memory);
        assertThat(s.act(ME, "rangi", new NpcChatService.ActRequest("play", null, "kart", "12:00")).ok()).isTrue();
        assertThat(s.play(ME, "rangi", new NpcChatService.PlayRequest("kart", "quit", null)).ended()).isTrue();
        assertThat(s.companionOf("rangi", ME.playerId())).isNull();
        assertThat(s.bonds().load(ME.playerId(), "rangi").score()).isZero();
        assertThat(s.play(ME, "rangi", new NpcChatService.PlayRequest("kart", "start", null)).speech()).as("세션 없으면 말 없음").isEmpty();
        assertThatThrownBy(() -> s.play(ME, "rangi", new NpcChatService.PlayRequest("kart", "dance", null))).extracting("code")
                .isEqualTo("INVALID_PLAY_EVENT");

        NpcState.Snapshot st = s.state().now("mongsil");
        NpcChatService.Said line = s.playLine(ME.playerId(), NpcPersonas.find("mongsil").orElseThrow(), "kart", "start", "주민하나", st, false, null);
        assertThat(line.speech()).isEqualTo("좋아, 한 판 해 보자");
        assertThat(llm.calls.getLast().getLast().content()).contains("카트 하는 중", "출발");
    }

    @Test
    void recordsOnlyAValidatedLlmTurnAsStoryEvidence() {
        FakeMemory memory = new FakeMemory();
        List<String> recorded = new ArrayList<>();
        Clock clock = Clock.fixed(memory.now, java.time.ZoneOffset.UTC);
        NpcChatService service = new NpcChatService(
                new NpcProperties(true, null, null, null, 20, Duration.ofMinutes(1), null, true),
                new FakeLlm(m -> reply("happy", "none", "", "서울 생활은 즐거워요.")), JSON,
                new FakeStage(), memory,
                (playerId, npcCode, response) -> recorded.add(playerId + ":" + npcCode + ":" + response), clock);

        service.llmEveryone(true);
        ChatReply reply = service.chat(ME, "mongsil", say("서울 생활은 어때?"));

        assertThat(recorded).containsExactly(ME.playerId() + ":mongsil:" + reply.speech());

        recorded.clear();
        NpcChatService fallback = new NpcChatService(
                new NpcProperties(true, null, null, null, 20, Duration.ofMinutes(1), null, true),
                new FakeLlm(m -> reply("happy", "none", "", "invalid english response")), JSON,
                new FakeStage(), new FakeMemory(),
                (playerId, npcCode, response) -> recorded.add(response), clock);
        fallback.llmEveryone(true);
        fallback.chat(ME, "mongsil", say("집을 추천해 줘"));
        assertThat(recorded).isEmpty();
    }
}
