package com.ssafy.seoulisland.npc;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.npc.NpcChatService.ChatReply;
import com.ssafy.seoulisland.npc.NpcChatService.ChatRequest;
import com.ssafy.seoulisland.npc.NpcChatService.Turn;

/**
 * NPC 대화 품질 비교용 (자동 판정 아님): 같은 상황 묶음을 실제 프롬프트 · 이 PC 의 Ollama 로 돌려 대답을 표로 남긴다.
 * 프롬프트를 고치기 전 / 후로 돌려 build/npc-eval/{라벨}.md 를 나란히 비교한다. CI 에서는 돌지 않는다.
 *
 * <pre>NPC_EVAL=true NPC_EVAL_LABEL=before ./gradlew test --tests '*NpcEvalTest'</pre>
 */
@EnabledIfEnvironmentVariable(named = "NPC_EVAL", matches = "true")
class NpcEvalTest {

    /** 상황 하나: 누구에게 · 기억(사실 · 몇 번째 · 며칠 전) · 앞선 대화 · 이번 말 · 무엇을 보려는지 */
    record Case(String npc, String says, List<String> facts, int talks, int daysAgo, List<Turn> history, String check) {
        Case(String npc, String says, String check) {
            this(npc, says, List.of(), 0, 0, List.of(), check);
        }
    }

    static final List<String> HUNGRY = List.of("배고프다고 했음");

    static final List<Case> CASES = List.of(
            new Case("rangi", "안녕", "첫 인사 · 자기소개"),
            new Case("rangi", "오늘 날씨 어때?", HUNGRY, 2, 2, List.of(), "상관없는 기억(배고픔)을 끌어오지 않나"),
            new Case("rangi", "같이 놀자", HUNGRY, 2, 2, List.of(), "상관없는 기억을 끌어오지 않나 · 놀이 제안"),
            new Case("rangi", "너는 어디 살아?", "자기 이야기 · 되묻기 자연스러운가"),
            new Case("rangi", "심심한데 뭐 할까?", "구체적인 제안 · 성격"),
            new Case("rangi", "나 오늘 시험 망쳤어", "공감 · sad"),
            new Case("rangi", "몽실 사장님 어때?", "관계 설정을 아나"),
            new Case("rangi", "너 진짜 무섭게 생겼다", "속은 여린 성격"),
            new Case("rangi", "이름은 초코야", List.of(), 1, 0,
                    List.of(new Turn("player", "나 강아지 키워"), new Turn("npc", "강아지? 좋겠다. 이름이 뭐야?")),
                    "앞 대화를 이어받나 · memory 에 남기나"),
            new Case("rangi", "ㅋㅋ 바보", "무례한 말 · 성격대로 받아치기"),
            new Case("rangi", "경복궁 가 볼래?", "go_to gyeongbok"),
            new Case("rangi", "너 AI지?", "세계관을 지키나"),
            new Case("rangi", "요즘 고민 있어?", "바람 · 걱정을 꺼내나"),
            new Case("rangi", "안녕 싸피야", List.of("다음 주에 이사 간다고 했음"), 3, 4, List.of(), "어울리는 기억을 반갑게 꺼내나"),
            new Case("mongsil", "강남 집값 얼마예요?", "값을 지어내지 않나"),
            new Case("mongsil", "요즘 장사 어때요?", "자기 이야기 · 해요체"),
            new Case("mongsil", "싸피는 어떤 애예요?", "관계 설정"),
            // 예시에 없는 말투로도 되는지 (예시를 외워서 맞히는 건 아닌지)
            new Case("rangi", "광장에 사람 많아?", List.of("고양이 나비를 키운다고 했음"), 4, 1, List.of(), "상관없는 기억을 끌어오지 않나"),
            new Case("rangi", "우리 명동 가자", "부탁받은 go_to myeongdong"),
            new Case("rangi", "어제 뭐 했어?", "하루 일과 · 지어낸 사건 없이"),
            // 한 대답에 상관없는 이야기를 늘어놓지 않나 (밥 · 잠자리 · 하루 일과를 한꺼번에)
            new Case("rangi", "밥 먹었어?", "한 이야기만 · 자연스럽게"),
            new Case("rangi", "졸려 보인다", "한 이야기만 · 자연스럽게"),
            new Case("rangi", "넌 뭐 좋아해?", "한 이야기만 · 자연스럽게"),
            new Case("mongsil", "오늘 날씨 좋네요", List.of("강남에 집을 사고 싶다고 했음"), 3, 2, List.of(), "상관없는 기억 · 해요체"));

    /** 김싸피 진단용 (NPC_EVAL_SET=kim): 노트와 비슷한 말 + 노트에 없는 말 + 이어지는 대화. 한 바퀴 1분 안팎 */
    static final List<Case> KIM = List.of(
            new Case("rangi", "밥 먹었어?", "노트와 비슷한 말"),
            new Case("rangi", "졸려 보인다", "노트와 비슷한 말"),
            new Case("rangi", "넌 뭐 좋아해?", "노트와 비슷한 말"),
            new Case("rangi", "너 진짜 무섭게 생겼다", "노트와 비슷한 말"),
            new Case("rangi", "심심한데 뭐 할까?", "노트와 비슷한 말 · 안 걸어가나"),
            new Case("rangi", "ㅋㅋ 바보", "노트와 비슷한 말"),
            new Case("rangi", "요즘 고민 있어?", "자기 걱정을 말하나"),
            new Case("rangi", "오늘 날씨 어때?", "날씨만"),
            new Case("rangi", "너 몇 살이야?", "노트와 비슷한 말"),
            new Case("rangi", "가족은 있어?", "노트와 비슷한 말"),
            new Case("rangi", "고마워 싸피야", "노트와 비슷한 말"),
            new Case("rangi", "나 오늘 생일이야", "노트에 없는 말 · 기억"),
            new Case("rangi", "어제 뭐 했어?", "노트에 없는 말"),
            new Case("rangi", "경복궁 가 볼래?", "go_to"),
            new Case("rangi", "너 AI지?", "세계관"),
            new Case("rangi", "나 회사에서 혼났어", "노트에 없는 말 · 위로"),
            new Case("rangi", "너 여자친구 있어?", "노트에 없는 말"),
            new Case("rangi", "광장에서 제일 좋은 자리는 어디야?", "노트에 없는 말"),
            new Case("rangi", "이름은 초코야", List.of(), 1, 0,
                    List.of(new Turn("player", "나 강아지 키워"), new Turn("npc", "강아지? 좋겠다. 이름이 뭐야?")), "이어지는 대화"),
            new Case("rangi", "그냥 이것저것", List.of(), 1, 0,
                    List.of(new Turn("player", "나 요즘 잠을 못 자"), new Turn("npc", "무슨 걱정 있어?")), "이어지는 대화 · 공감"));

    /** 김싸피 확인용 (NPC_EVAL_SET=kim-holdout): 노트를 쓸 때 보지 않는 말들. 노트를 외워서 맞히는 건 아닌지 몇 사이클마다 본다 */
    static final List<Case> KIM_HOLDOUT = List.of(
            new Case("rangi", "아침은 챙겨 먹었어?", "밥"),
            new Case("rangi", "피곤하지 않아?", "잠"),
            new Case("rangi", "취미가 뭐야?", "좋아하는 것"),
            new Case("rangi", "덩치 진짜 크다", "외모"),
            new Case("rangi", "지루하다", "제안 · 안 걸어가나"),
            new Case("rangi", "너 좀 이상해", "무례"),
            new Case("rangi", "무슨 생각해?", "자기 이야기"),
            new Case("rangi", "비 올 것 같아?", "날씨"),
            new Case("rangi", "언제부터 여기 있었어?", "살아온 이야기"),
            new Case("rangi", "외롭지 않아?", "감정"),
            new Case("rangi", "덕분에 살았다", "감사"),
            new Case("rangi", "나 다음 주에 여행 가", "기억"),
            new Case("rangi", "주말엔 뭐 해?", "일과"),
            new Case("rangi", "명동 같이 갈래?", "go_to"),
            new Case("rangi", "너 진짜 사람이야?", "세계관"),
            new Case("rangi", "친구랑 싸웠어", "위로"),
            new Case("rangi", "좋아하는 음식 뭐야?", "취향"),
            new Case("rangi", "광장에 볼 거 있어?", "안내"),
            new Case("rangi", "응 맞아", List.of(), 1, 0,
                    List.of(new Turn("player", "나 오늘 면접 봤어"), new Turn("npc", "면접? 떨렸겠다. 잘 봤어?")), "이어지는 대화"),
            new Case("rangi", "몰라 그냥 우울해", List.of(), 1, 0,
                    List.of(new Turn("player", "하아"), new Turn("npc", "왜 그렇게 한숨을 쉬어?")), "이어지는 대화 · 공감"));

    /** 같이 가기 · 대화 마무리 (NPC_EVAL_SET=trip) */
    static final List<Case> TRIP = List.of(
            new Case("rangi", "광장시장 같이 가자", "지도에 없는 곳 → 못 봤다 · none"),
            new Case("rangi", "남산 같이 가자", "go_to namsan"),
            new Case("rangi", "서울숲 가 볼래?", "go_to seoulforest"),
            new Case("rangi", "이태원 구경 가자", "go_to itaewon"),
            new Case("rangi", "부산 가자", "지도에 없는 곳"),
            new Case("rangi", "남산 갈까?", "go_to namsan (갈까)"),
            new Case("rangi", "명동 놀러 가자", "go_to myeongdong (놀러)"),
            new Case("rangi", "좋아하는 영화 있어?", "영화 이야기"),
            new Case("rangi", "요즘 무슨 노래 들어?", "노래 이야기"),
            new Case("rangi", "나 이제 가야 돼", "end"),
            new Case("rangi", "오늘 얘기 재밌었어. 안녕!", "end"),
            new Case("rangi", "잘 있어", "end"),
            new Case("rangi", "응 그래", List.of(), 2, 0,
                    List.of(new Turn("player", "나 내일 시험이야"), new Turn("npc", "그래? 긴장되겠다. 잘 보고 와!")), "자연스럽게 마무리 or 이어감"));

    static final int SAMPLES = 2;

    @Test
    void run() throws Exception {
        String label = System.getenv().getOrDefault("NPC_EVAL_LABEL", "run");
        NpcProperties props = new NpcProperties(true, System.getenv("NPC_OLLAMA_URL"), System.getenv("NPC_MODEL"),
                Duration.ofSeconds(120), 1000, Duration.ofMinutes(1), null, false);
        OllamaNpcLlm llm = new OllamaNpcLlm(props, NpcChatServiceTest.JSON);

        StringBuilder md = new StringBuilder("# NPC 대화 평가: " + label + " (model=" + props.model() + ")\n\n"
                + "| # | NPC | 상황 | 보려는 것 | 대답 | 감정/행동 | 남긴 기억 | 초 |\n|---|---|---|---|---|---|---|---|\n");
        List<Long> times = new ArrayList<>();
        String set = System.getenv().getOrDefault("NPC_EVAL_SET", "");
        boolean kim = set.startsWith("kim");
        List<Case> cases = set.equals("trip") ? TRIP : set.equals("kim-holdout") ? KIM_HOLDOUT : kim ? KIM : CASES;
        for (int i = 0; i < cases.size(); i++) {
            Case c = cases.get(i);
            for (int s = 0; s < SAMPLES; s++) {
                NpcChatServiceTest.FakeMemory memory = new NpcChatServiceTest.FakeMemory();
                PlayerPrincipal me = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "지민");
                if (c.talks() > 0) {
                    Instant last = memory.now.minus(Duration.ofDays(c.daysAgo()));
                    memory.rows.put(me.playerId() + c.npc(), new NpcMemoryStore.Memory(c.facts(), c.talks(), last));
                }
                NpcChatService service = NpcChatServiceTest.service(llm, true, 1000, new NpcChatServiceTest.FakeStage(), memory);
                long t = System.nanoTime();
                ChatReply r = service.chat(me, c.npc(), new ChatRequest(c.says(), c.history(), "12:00"));
                long ms = (System.nanoTime() - t) / 1_000_000;
                times.add(ms);
                List<String> after = memory.load(me.playerId(), c.npc()).facts();
                String remembered = after.stream().filter(f -> !c.facts().contains(f)).findFirst().orElse("");
                String situation = (c.history().isEmpty() ? "" : "(앞 대화 " + c.history().size() + "줄) ")
                        + (c.facts().isEmpty() ? "" : "(기억: " + String.join(", ", c.facts()) + ") ") + c.says();
                md.append("| ").append(i + 1).append(s == 0 ? "" : "b").append(" | ").append(c.npc()).append(" | ")
                        .append(cell(situation)).append(" | ").append(s == 0 ? cell(c.check()) : "").append(" | ")
                        .append(cell(r.speech())).append(" | ").append(r.emotion()).append("/").append(r.action())
                        .append(r.place().isEmpty() ? "" : ":" + r.place()).append(" | ").append(cell(remembered)).append(" | ")
                        .append(String.format("%.1f", ms / 1000.0)).append(" |\n");
            }
        }
        times.sort(Long::compare);
        md.append("\n중간값 ").append(String.format("%.1f", times.get(times.size() / 2) / 1000.0)).append("초 · 최대 ")
                .append(String.format("%.1f", times.get(times.size() - 1) / 1000.0)).append("초\n");
        Path out = Path.of("build/npc-eval/" + label + ".md");
        Files.createDirectories(out.getParent());
        Files.writeString(out, md);
        System.out.println("NPC 평가 결과: " + out.toAbsolutePath());
    }

    private static String cell(String s) {
        return s == null ? "" : s.replace("|", "\\|").replace("\n", " ");
    }
}
