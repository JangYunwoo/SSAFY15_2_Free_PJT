package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.npc.NpcChatService.Said;
import com.ssafy.seoulisland.npc.NpcChatService.Turn;

/** 2단계 성격 · 말투 (docs/qa/npc-eval): 성격 정의 데이터 · 상태 노트 · 상담원 말투 · 말버릇 몰아 쓰기 */
class NpcPersonalityTest {

    @Test
    @DisplayName("16명 모두 성격 정의: 핵심 성격 3 · 관심사 · 싫어하는 것 · 길이 · 자주 쓰는 말 · 안 쓰는 말 · 감정 · 부르는 법 · 역할")
    void 성격_정의() {
        for (String code : NpcNotes.NPCS) {
            NpcPeople.Traits c = NpcPeople.of(code).character();
            assertThat(c).as(code).isNotNull();
            assertThat(c.traits()).as(code + " 핵심 성격").hasSize(3);
            assertThat(c.likes()).as(code).isNotEmpty();
            assertThat(c.dislikes()).as(code).isNotEmpty();
            assertThat(c.length()).as(code).isIn("짧게", "보통");
            assertThat(c.phrases()).as(code).isNotEmpty();
            assertThat(c.avoid()).as(code).isNotEmpty();
            assertThat(c.emotion()).as(code).isNotBlank();
            assertThat(c.callsPlayer()).as(code).isNotBlank();
            assertThat(c.role()).as(code).isNotBlank();
            // 자주 쓰는 말과 안 쓰는 말이 겹치면 대사 검사가 제 말을 막는다
            assertThat(c.phrases()).as(code).doesNotContainAnyElementsOf(c.avoid());
            // 성격 정의가 대화 규칙에 들어간다
            assertThat(NpcPersonas.find(code).orElseThrow().systemPrompt()).contains("말하는 법:").contains(c.traits().get(0));
        }
    }

    @Test
    @DisplayName("주민마다 자주 쓰는 말이 서로 다르다 (모두 같은 말투가 아니게)")
    void 자주_쓰는_말_다름() {
        Set<String> seen = new java.util.HashSet<>();
        List<String> dup = new ArrayList<>();
        for (String code : NpcNotes.NPCS) {
            for (String p : NpcPeople.of(code).character().phrases()) {
                if (!seen.add(p)) {
                    dup.add(code + ":" + p);
                }
            }
        }
        assertThat(dup).isEmpty();
    }

    @Test
    @DisplayName("16명 모두 상태 노트 (지금 있는 곳 · 우리 사이 · 부탁 상태) — 쉬는 모드가 '잘 못 들었어' 로 빠지지 않게")
    void 상태_노트() {
        for (String code : NpcNotes.NPCS) {
            Map<String, String> where = Map.of("time", "night", "doing", "rest", "bond", "new", "mood", "calm", "energy", "ok");
            NpcNotes.Pick w = NpcNotes.pick(code, "여기가 어디야?", NpcIntent.of("여기가 어디야?"), List.of(), where);
            assertThat(w.note().topic()).as(code).isEqualTo("where_here");
            for (String bond : List.of("new", "known", "friend", "close")) {
                NpcNotes.Pick r = NpcNotes.pick(code, "우리 어떤 사이야?", NpcIntent.of("우리 어떤 사이야?"), List.of(),
                        Map.of("bond", bond, "time", "night"));
                assertThat(r.note().topic()).as(code + " " + bond).isEqualTo("relation");
                assertThat(r.reply().when()).as(code + " " + bond + " 친밀도 변형").isNotNull().containsEntry("bond", List.of(bond));
            }
            for (String state : List.of("new", "open", "ready", "done")) {
                NpcNotes.Pick q = NpcNotes.pick(code, "네가 부탁한 거 어떻게 하면 돼?", NpcIntent.of("네가 부탁한 거 어떻게 하면 돼?"), List.of(),
                        Map.of("request", state, "bond", "new"));
                assertThat(q.note().topic()).as(code + " " + state).isEqualTo("request_status");
                assertThat(q.reply().when()).as(code + " 부탁 " + state + " 변형").isNotNull().containsEntry("request", List.of(state));
            }
        }
    }

    @Test
    @DisplayName("자리표시: {about} 은 지금 하는 일 · {request} 는 부탁 이름 (모르면 일반 말) · 부탁 이름의 그림 글자는 뗀다")
    void 자리표시() {
        NpcState.Snapshot now = new NpcState(java.time.Clock.systemUTC()).now("fish");
        assertThat(NpcChatService.fill("여기? {about}이야.", "토리", now, null)).isEqualTo("여기? " + now.about() + "이야.");
        assertThat(NpcChatService.fill("{request}, 그거면 돼.", "토리", now, "토마토 1개 가져다주기")).isEqualTo("토마토 1개 가져다주기, 그거면 돼.");
        assertThat(NpcChatService.fill("{request}, 그거면 돼.", "토리", now, null)).isEqualTo("아까 그 부탁, 그거면 돼.");
        assertThat(NpcChatService.fill("{name}, 안녕", "토리", now, null)).isEqualTo("토리, 안녕");
        assertThat(NpcChatService.plainLabel("🎁 토마토 1개 가져다주기")).isEqualTo("토마토 1개 가져다주기");
        assertThat(NpcChatService.plainLabel("💬 레미에게 말 전하기")).isEqualTo("레미에게 말 전하기");
        assertThat(NpcChatService.requestContext("open", "토마토 1개 가져다주기")).contains("토마토").contains("아직 안 끝남");
        assertThat(NpcChatService.requestContext("new", null)).contains("없음");
    }

    @Test
    @DisplayName("상담원 말투 · 그 주민이 안 쓰는 말을 찾는다 (LLM 은 한 번 다시 묻는다)")
    void 상담원_말투() {
        assertThat(NpcChatService.unlike("fish", "무엇을 도와드릴까요?")).isNotEmpty();
        assertThat(NpcChatService.unlike("fish", "찌 보는 중이야. 조용히 해.")).isEmpty();
        String avoid = NpcPeople.of("rangi").character().avoid().get(0);
        assertThat(NpcChatService.unlike("rangi", "음, " + avoid)).contains(avoid);
    }

    @Test
    @DisplayName("말버릇 몰아 쓰기: 바로 앞 대답에 말끝 말버릇을 썼으면 이번 말끝 말버릇은 뗀다 · 처음이면 둔다")
    void 말버릇() {
        Said said = new Said("오늘은 풀이 맑다음매.", "neutral", "");
        assertThat(NpcChatService.untic("bug", said, List.of()).speech()).isEqualTo("오늘은 풀이 맑다음매.");
        List<Turn> history = List.of(new Turn("player", "안녕"), new Turn("npc", "왔어음매."));
        assertThat(NpcChatService.untic("bug", said, history).speech()).isEqualTo("오늘은 풀이 맑다.");
        List<Turn> plain = List.of(new Turn("player", "안녕"), new Turn("npc", "왔어."));
        assertThat(NpcChatService.untic("bug", said, plain).speech()).isEqualTo("오늘은 풀이 맑다음매."); // S4: 첨벙(곰)이 사람이 되어 말끝 말버릇이 없어 솜이(음매)로 본다
        // 말 앞 말버릇(at: start): 최근 대답 셋 중 하나라도 그 말버릇으로 시작했으면 뗀다 (11-01 평가 말버릇 34%)
        Said guide = new Said("있잖아요, 청계천은 밤이 더 예뻐요.", "happy", "");
        List<Turn> g = List.of(new Turn("npc", "있잖아요, 오늘 바빠요."));
        assertThat(NpcChatService.untic("guide", guide, g).speech()).isEqualTo("청계천은 밤이 더 예뻐요.");
        List<Turn> noTic = List.of(new Turn("npc", "오늘 바빠요."));
        assertThat(NpcChatService.untic("guide", guide, noTic).speech()).isEqualTo(guide.speech());
    }

    @Test
    @DisplayName("말 앞 말버릇: 맞장구는 두고 · 낱말 일부(음식)는 안 뗌 · 셋보다 오래된 대답은 안 봄 · 말버릇뿐이면 둠")
    void 말앞_말버릇() {
        List<Turn> heol = List.of(new Turn("npc", "헐, 진짜?"));
        assertThat(NpcChatService.untic("seohyun", new Said("헐 뭐야ㅋㅋㅋ", "happy", ""), heol).speech()).isEqualTo("뭐야ㅋㅋㅋ");
        assertThat(NpcChatService.untic("seohyun", new Said("헐, 받았지! 축하해.", "happy", ""), heol).speech()).isEqualTo("받았지! 축하해.");
        assertThat(NpcChatService.untic("seohyun", new Said("헐", "happy", ""), heol).speech()).isEqualTo("헐");

        List<Turn> hmm = List.of(new Turn("npc", "음… 오늘은 물 주는 날이야."));
        assertThat(NpcChatService.untic("woojoo", new Said("음... 나는 비빔밥.", "happy", ""), hmm).speech()).isEqualTo("나는 비빔밥.");
        assertThat(NpcChatService.untic("woojoo", new Said("음식은 다 좋아.", "happy", ""), hmm).speech()).isEqualTo("음식은 다 좋아.");
        // "음식" 으로 시작한 앞 대답은 말버릇을 쓴 게 아니다
        List<Turn> food = List.of(new Turn("npc", "음식은 다 좋아."));
        assertThat(NpcChatService.untic("woojoo", new Said("음… 졸려.", "sad", ""), food).speech()).isEqualTo("음… 졸려.");

        List<Turn> seoa = List.of(new Turn("npc", "네, 확인했습니다. 내일 봬요."));
        assertThat(NpcChatService.untic("seoa", new Said("네, 확인했습니다. 보상 얘기는 처음 들어요.", "neutral", ""), seoa).speech())
                .isEqualTo("네, 보상 얘기는 처음 들어요.");

        List<Turn> old = List.of(new Turn("npc", "헐, 진짜?"), new Turn("npc", "그렇구나."), new Turn("npc", "좋아."), new Turn("npc", "응응."));
        assertThat(NpcChatService.untic("seohyun", new Said("헐 대박.", "happy", ""), old).speech()).isEqualTo("헐 대박.");
    }

    @Test
    @DisplayName("상담원 말투: 짧은 앞 문장이 붙어도 그 문장만 뗀다 · 11-01 평가의 거절 말투도 잡는다")
    void 상담원_말투_떼기() {
        Said said = new Said("안녕하세요. 무엇을 도와드릴까요?", "happy", "");
        assertThat(NpcChatService.dropUnlike("jinuk", said).speech()).isEqualTo("안녕하세요.");
        assertThat(NpcChatService.unlike("jinuk", "혹시 다른 도움이 필요하신가요?")).isNotEmpty();
        assertThat(NpcChatService.unlike("seoa", "죄송합니다. 그런 일은 할 수 없습니다.")).isNotEmpty();
        assertThat(NpcChatService.unlike("seoa", "죄송합니다. 그런 말은 도와드릴 수 없습니다.")).isNotEmpty();
        assertThat(NpcChatService.unlike("seoa", "오늘 시장이 좀 출렁였어요.")).isEmpty();
    }
}
