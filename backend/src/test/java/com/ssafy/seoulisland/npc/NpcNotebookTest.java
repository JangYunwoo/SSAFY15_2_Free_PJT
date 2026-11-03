package com.ssafy.seoulisland.npc;

import static com.ssafy.seoulisland.npc.NpcChatServiceTest.ME;
import static com.ssafy.seoulisland.npc.NpcChatServiceTest.say;
import static com.ssafy.seoulisland.npc.NpcChatServiceTest.seated;
import static com.ssafy.seoulisland.npc.NpcChatServiceTest.service;
import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.npc.NpcChatService.ChatReply;
import com.ssafy.seoulisland.npc.NpcChatServiceTest.FakeLlm;
import com.ssafy.seoulisland.npc.NpcChatServiceTest.FakeMemory;
import com.ssafy.seoulisland.npc.NpcChatServiceTest.FakeStage;

/**
 * 10단계 — 주민을 찾고 기억하게 (설계 14-2 R4 · R5). 시계는 손으로 돌린다 (FakeMemory.now).
 * <ul>
 *   <li>주민 수첩: 16명 있는 곳이 계획표 API 와 같은 칸 · 친밀도 단계와 다음 단계까지</li>
 *   <li>알게 된 것: 대화에서 주민이 자기 사실을 말하면 (노트 reveals) 수첩에 채워짐 — 쉬는 모드 · 대화 모드 둘 다</li>
 *   <li>쉬는 모드 기억: GPU 꺼진 채 "나 내일 시험이야" → 정해진 틀로 기억 한 줄 → 다음 만남 인사가 "시험은 어땠어?"</li>
 * </ul>
 */
class NpcNotebookTest {

    @SuppressWarnings("unchecked")
    static List<Map<String, Object>> residents(Map<String, Object> notebook) {
        return (List<Map<String, Object>>) notebook.get("residents");
    }

    @SuppressWarnings("unchecked")
    static Map<String, Object> card(Map<String, Object> notebook, String code) {
        return residents(notebook).stream().filter(r -> code.equals(r.get("code"))).findFirst().orElseThrow();
    }

    @SuppressWarnings("unchecked")
    static Set<String> known(Map<String, Object> notebook, String code) {
        Set<String> out = new HashSet<>();
        for (Map<String, Object> f : (List<Map<String, Object>>) card(notebook, code).get("facts")) {
            if (Boolean.TRUE.equals(f.get("known"))) {
                assertThat((String) f.get("text")).as("알게 된 칸엔 들은 말").isNotBlank();
                out.add((String) f.get("id"));
            } else {
                assertThat(f).as("모르는 칸은 내용을 안 보여 줌").doesNotContainKey("text");
            }
        }
        return out;
    }

    @Test
    @DisplayName("끝 기준: 수첩의 16명 있는 곳 · 하는 일이 계획표 API(같은 섬 시각)의 칸과 같다 — 화면은 그 자리로 [길 안내]")
    @SuppressWarnings("unchecked")
    void notebookMatchesPlan() {
        FakeMemory memory = new FakeMemory();
        NpcChatService s = service(seated(3, 3), true, 1000, new FakeStage(), memory);
        for (int step = 0; step < 6; step++) {
            memory.now = memory.now.plus(Duration.ofMinutes(3)); // 섬 4시간 남짓씩
            Map<String, Object> book = s.notebook(ME);
            Map<String, Object> plan = s.plan(null);
            int minute = (int) book.get("minute");
            Map<String, Object> today = (Map<String, Object>) ((Map<String, Object>) plan.get("days")).get(String.valueOf(book.get("day")));
            assertThat(residents(book)).hasSize(NpcNotes.NPCS.size()).hasSize(29); // 주민 29명 (AI 주민 16명 포함, 보리 제외)
            for (Map<String, Object> r : residents(book)) {
                String code = (String) r.get("code");
                Map<String, Object> entry = ((List<Map<String, Object>>) today.get(code)).stream()
                        .filter(e -> minute >= (int) e.get("start") && minute < (int) e.get("end")).findFirst().orElseThrow();
                assertThat(r.get("at")).as(code + " 있는 곳").isEqualTo(entry.get("at"));
                assertThat(r.get("state")).as(code).isEqualTo(entry.get("doing"));
                assertThat(r.get("start")).isEqualTo(entry.get("start"));
                assertThat((String) r.get("doing")).as(code + " 하는 일 (섬 말)").isNotBlank();
                assertThat((String) r.get("name")).isEqualTo(NpcPeople.of(code).name());
                assertThat((Map<String, Object>) r.get("bond")).containsEntry("stage", "new").containsEntry("next", "known")
                        .containsEntry("progress", 0.0);
            }
        }
    }

    @Test
    @DisplayName("수첩 친밀도: 단계 · 다음 단계 · 다음 단계까지 얼마나 왔나 (점수 숫자 없이 0~1) · 단짝이면 다음 없음")
    @SuppressWarnings("unchecked")
    void bondProgress() {
        NpcChatService s = service(seated(3, 3), true, 1000, new FakeStage(), new FakeMemory());
        var rows = ((NpcBondStore.Local) s.bonds()).rows;
        rows.put(ME.playerId() + ":kart", new NpcBondStore.Bond(25, 3, NpcChatServiceTest.island(19 * 60), -1, null, 0, 0));
        rows.put(ME.playerId() + ":bug", new NpcBondStore.Bond(130, 40, NpcChatServiceTest.island(19 * 60), -1, null, 0, 2));
        Map<String, Object> book = s.notebook(ME);
        assertThat((Map<String, Object>) card(book, "kart").get("bond")).containsEntry("stage", "known").containsEntry("next", "friend")
                .containsEntry("progress", 0.5).containsEntry("met", 3);
        assertThat((Map<String, Object>) card(book, "bug").get("bond")).containsEntry("stage", "close").containsEntry("next", null)
                .containsEntry("progress", 1.0);
    }

    @Test
    @DisplayName("끝 기준: 대화에서 들은 사실이 수첩에 채워짐 — 쉬는 모드(노트 reveals) · 대화 모드(같은 규칙이 고를 노트) · 못 알아들은 말은 안 채움")
    void factsFillNotebook() {
        // 쉬는 모드 (GPU 꺼짐)
        NpcChatService rest = service(seated(0, 0), true, 1000, new FakeStage(), new FakeMemory());
        assertThat(known(rest.notebook(ME), "kart")).isEmpty();
        ChatReply age = rest.chat(ME, "kart", say("몇 살이야?"));
        assertThat(age.mode()).isEqualTo(NpcChatService.REST);
        assertThat(lines("kart", "age")).contains(age.speech());
        rest.chat(ME, "kart", say("무서운 거 있어?"));
        rest.chat(ME, "kart", say("두식 알아?"));
        rest.chat(ME, "kart", say("뿌잉뿌잉 쀼쀼"));
        assertThat(known(rest.notebook(ME), "kart")).containsExactlyInAnyOrder("kart.age", "kart.fear", "kart.with.stairs");
        assertThat(known(rest.notebook(ME), "rangi")).as("다른 주민 칸은 그대로").isEmpty();
        assertThat(known(rest.notebook(NpcRefusalsTest.someone("남")), "kart")).as("다른 사람 수첩은 그대로").isEmpty();

        // 대화 모드 (LLM): 주민 대사는 LLM 이 만들어도, 이 말에 쉬는 모드 규칙이 고를 노트가 자기 사실 노트면 남긴다
        NpcChatService talk = service(new FakeLlm(m -> NpcChatServiceTest.reply("happy", "none", "", "빠른 거! 출발 신호가 최고야.")),
                true, 1000, new FakeStage(), new FakeMemory());
        ChatReply like = talk.chat(ME, "kart", say("뭐 좋아해?"));
        assertThat(like.mode()).isEqualTo(NpcChatService.TALK);
        talk.chat(ME, "kart", say("오늘 날씨 좋다"));
        assertThat(known(talk.notebook(ME), "kart")).containsExactly("kart.like");
    }

    @Test
    @DisplayName("끝 기준: GPU 꺼진 채 \"나 내일 시험이야\" → 기억 한 줄 \"내일 시험이 있다고 했음\" → 다음 만남(30분 뒤) 인사가 \"시험은 어땠어?\" · 한 번만 · 16명 모두")
    void restModeRemembersExam() {
        for (String code : NpcNotes.NPCS) {
            FakeMemory memory = new FakeMemory();
            NpcChatService s = service(seated(0, 0), true, 1000, new FakeStage(), memory);
            ChatReply told = s.chat(ME, code, say("나 내일 시험이야"));
            assertThat(told.mode()).isEqualTo(NpcChatService.REST);
            assertThat(told.intent()).isEqualTo(NpcIntent.LIFE_EVENT);
            assertThat(eventLines(code, "exam")).as(code + " 시험 응원").contains(told.speech());
            assertThat(memory.load(ME.playerId(), code).facts()).as(code).containsExactly("내일 시험이 있다고 했음");

            memory.now = memory.now.plus(Duration.ofMinutes(5));
            assertThat(memoLines(code, "exam")).as(code + " 같은 만남엔 되묻지 않음").doesNotContain(s.chat(ME, code, say("안녕")).speech());

            memory.now = memory.now.plus(Duration.ofMinutes(31));
            String hello = s.chat(ME, code, say("안녕")).speech();
            assertThat(memoLines(code, "exam")).as(code + " 다음 만남 인사").contains(hello);
            assertThat(hello).contains("시험");
            assertThat(memory.load(ME.playerId(), code).facts()).as(code).containsExactly("내일 시험이 있다고 했음", "시험 어땠는지 물어봤음");

            memory.now = memory.now.plus(Duration.ofMinutes(40));
            assertThat(memoLines(code, "exam")).as(code + " 한 번 물었으면 또 안 물음").doesNotContain(s.chat(ME, code, say("안녕")).speech());
        }
    }

    @Test
    @DisplayName("중요한 일 규칙 (쉬는 모드 기억): 종류 · 날짜 말 · 기억 한 줄 — 주민에게 묻는 말 · 망친 시험 · 장소 이름은 안 잡음")
    void lifeEventRules() {
        record Case(String said, String kind, String memory) {
        }
        List<Case> cases = List.of(
                new Case("나 내일 시험이야", "exam", "내일 시험이 있다고 했음"),
                new Case("다음 주에 면접 봐", "interview", "다음 주 면접이 있다고 했음"),
                new Case("나 감기 걸렸어", "sick", "몸이 아프다고 했음"),
                new Case("오늘 좀 아파", "sick", "오늘 몸이 아프다고 했음"),
                new Case("다음 달에 이사 가", "moving", "다음 달 이사 간다고 했음"),
                new Case("오늘 내 생일이야", "birthday", "오늘 생일이라고 했음"),
                new Case("나 자격증 시험 합격했어!", "good_news", "좋은 일이 있었다고 했음"),
                new Case("주말에 수능 모의고사 봐", "exam", "주말에 시험이 있다고 했음"),
                new Case("너 생일 언제야?", null, null),
                new Case("어디 아파?", null, null),
                new Case("시험 망쳤어", null, null),
                new Case("운전면허 시험장 어디야?", null, null),
                new Case("아파트 살아", null, null),
                new Case("이사장님 오셨어", null, null));
        List<String> wrong = new ArrayList<>();
        for (Case c : cases) {
            NpcLifeEvents.Event e = NpcLifeEvents.detect(NpcIntent.normalize(c.said()));
            String kind = e == null ? null : e.kind(), mem = e == null ? null : e.memory();
            if (!java.util.Objects.equals(kind, c.kind()) || !java.util.Objects.equals(mem, c.memory())) {
                wrong.add(c.said() + " → " + kind + " / " + mem);
            }
            if (c.kind() != null) {
                assertThat(NpcIntent.of(c.said())).as(c.said()).extracting(NpcIntent.Result::intent, NpcIntent.Result::event)
                        .containsExactly(NpcIntent.LIFE_EVENT, c.kind());
            }
        }
        assertThat(wrong).isEmpty();
        // 대화 모드 LLM 이 같은 꼴로 남긴 기억도 같은 일로 본다 · 가장 최근 일이 물어본 일이면 없음
        assertThat(NpcLifeEvents.pending(List.of("고양이를 키운다고 했음", "다음 주 면접이 있다고 했음"))).isEqualTo("interview");
        assertThat(NpcLifeEvents.pending(List.of("다음 주 면접이 있다고 했음", "면접 어땠는지 물어봤음"))).isNull();
        assertThat(NpcLifeEvents.pending(List.of("고양이를 키운다고 했음"))).isNull();
    }

    @Test
    @DisplayName("데이터: 노트 reveals 는 사실 표(world.json known)에 있는 id · 표의 사실은 다 어느 노트가 말함 · 16명 모두 이름 · 나이 · 좋아하는 것 · 무서운 것 · 꿈 · 관계 하나 이상 · 중요한 일 노트 · 인사 기억 변형 여섯")
    void factsData() {
        Set<String> revealed = new HashSet<>();
        for (String code : NpcNotes.NPCS) {
            Set<String> table = new HashSet<>(NpcKnown.of(code).stream().map(NpcKnown.Fact::id).toList());
            for (String must : List.of("name", "age", "like", "fear", "dream")) {
                assertThat(table).as(code).contains(code + "." + must);
            }
            assertThat(table).as(code + " 관계").anyMatch(id -> id.startsWith(code + ".with."));
            for (NpcNotes.Note n : NpcNotes.all(code)) {
                assertThat(table).as(n.id() + " reveals").containsAll(n.reveals());
                revealed.addAll(n.reveals());
            }
            assertThat(NpcKnown.of(code)).allSatisfy(f -> assertThat(f.text()).doesNotContain("{"));
            for (String kind : List.of("exam", "interview", "sick", "moving")) {
                assertThat(eventLines(code, kind)).as(code + " life_event " + kind).isNotEmpty();
            }
            for (String kind : NpcIntent.LIFE_KINDS) {
                assertThat(memoLines(code, kind)).as(code + " 인사 memo " + kind).isNotEmpty();
            }
        }
        assertThat(NpcKnown.ALL.values().stream().flatMap(List::stream).map(NpcKnown.Fact::id)).as("말하는 노트가 없는 사실").allMatch(revealed::contains);
    }

    static List<String> lines(String code, String topic) {
        return NpcChatServiceTest.lines(code, topic);
    }

    /** life_event 노트의 그 일 변형 */
    static List<String> eventLines(String code, String kind) {
        return NpcNotes.all(code).stream().filter(n -> "life_event".equals(n.topic())).flatMap(n -> n.replies().stream())
                .filter(r -> r.when() != null && r.when().getOrDefault("event", List.of()).contains(kind)).map(NpcNotes.Reply::text).toList();
    }

    /** 인사 노트의 그 일 기억 변형 */
    static List<String> memoLines(String code, String kind) {
        return NpcNotes.all(code).stream().filter(n -> "greet".equals(n.topic())).flatMap(n -> n.replies().stream())
                .filter(r -> r.when() != null && r.when().getOrDefault("memo", List.of()).contains(kind)).map(NpcNotes.Reply::text).toList();
    }
}
