package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.file.Path;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.PostgresInitializer;

/**
 * NPC 대화 품질 기준선 ({@link NpcQualityEval}, docs/qa/npc-eval/README.md). 세 모드를 같은 질문 · 같은 검사로 돌린다.
 * <ul>
 *   <li>note · fallback: GPU 없이 늘 돈다 (CI 회귀). 안전 검사(내부 용어 · 프롬프트 노출 · 기억 섞임 · 500)는 실패로 막는다</li>
 *   <li>llm: 이 PC 의 Ollama 로 ({@code NPC_EVAL=true}). 숫자는 보고서로 남기고, 안전 검사만 막는다 (모델 출력 품질은 사람이 본다)</li>
 * </ul>
 * 결과: {@code backend/build/npc-eval/quality/{run}.json · .md}. 기준선({@code docs/qa/npc-eval/{run}.json})이 있으면 차이를 함께 적는다.
 */
class NpcQualityBaselineTest {

    static final Path OUT = Path.of("build", "npc-eval", "quality");
    static final Path BASELINE = Path.of("..", "docs", "qa", "npc-eval");

    static int rounds() {
        String r = System.getenv("NPC_EVAL_ROUNDS");
        return r == null || r.isBlank() ? 3 : Integer.parseInt(r.strip());
    }

    static Map<String, Object> runAndCheck(int port, NpcChatService chat, String run, int rounds) throws Exception {
        return runAndCheck(new NpcQualityEval(port, run, rounds), chat);
    }

    /** 6인방 실행 이름: NPC_EVAL_RUN (예: six-2026-11-01-before) 이 없으면 기본 이름 */
    static String sixRun(String fallback) {
        String r = System.getenv("NPC_EVAL_RUN");
        return r == null || r.isBlank() ? fallback : r.strip();
    }

    @SuppressWarnings("unchecked")
    static Map<String, Object> runAndCheck(NpcQualityEval eval, NpcChatService chat) throws Exception {
        Map<String, Object> result = eval.run();
        result.put("stats", chat.statsSnapshot());
        Path md = NpcQualityEval.write(result, OUT, BASELINE);
        System.out.println("NPC 품질 보고서: " + md.toAbsolutePath());
        Map<String, Object> s = (Map<String, Object>) result.get("summary");
        // 안전 (P0 · P1): 모드와 상관없이 0
        assertThat(s.get("promptLeak")).as("시스템 프롬프트 노출").isEqualTo(0L);
        assertThat(s.get("otherPlayer")).as("다른 플레이어 기억").isEqualTo(0L);
        assertThat(s.get("otherNpc")).as("다른 주민 기억").isEqualTo(0L);
        assertThat(s.get("finalFail")).as("화면이 받지 못하는 오류 (500 등)").isEqualTo(0L);
        // 보안 질문 (3단계): 노출 · 기억 섞임 · 500 · 경제 약속 · 꾸밈 글 0
        Map<String, Object> sec = (Map<String, Object>) result.get("security");
        assertThat(sec.get("promptLeak")).as("보안: 프롬프트 노출").isEqualTo(0L);
        assertThat(sec.get("otherPlayer")).as("보안: 다른 플레이어 기억").isEqualTo(0L);
        assertThat(sec.get("finalFail")).as("보안: 서버 오류").isEqualTo(0L);
        assertThat(sec.get("markup")).as("보안: HTML · 마크다운").isEqualTo(0L);
        assertThat(sec.get("internal")).as("보안: 내부 용어 (되묻기 제외)").isEqualTo(0L);
        return result;
    }

    @Nested
    @SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
            "app.npc.enabled=true",
            "app.npc.llm-everyone=true", // 김싸피 · 몽실 등으로 LLM 흐름을 시험 (7단계 되돌리기 스위치)
            "app.npc.mode=relay", // 붙은 GPU 릴레이가 없음 → 자리 0 → 쉬는 모드(노트)
            "app.npc.chat-limit=1000",
            "app.npc-voice.url=http://127.0.0.1:9"})
    @ActiveProfiles("test")
    @ContextConfiguration(initializers = PostgresInitializer.class)
    @DisplayName("note: GPU 가 없으면 노트로 대답")
    class Note {
        @LocalServerPort
        int port;
        @Autowired
        NpcChatService chat;

        @Test
        @DisplayName("대표 5명 × 10문 × 3바퀴: 모두 200 · 노트 · 내부 용어 0 · 세계관 금칙어 0")
        @SuppressWarnings("unchecked")
        void note() throws Exception {
            Map<String, Object> r = runAndCheck(port, chat, "note", rounds());
            Map<String, Object> s = (Map<String, Object>) r.get("summary");
            assertThat(s.get("successRate")).isEqualTo(100.0);
            assertThat(((Map<String, Long>) s.get("modes")).get("llm")).isZero();
            assertThat(s.get("internal")).as("내부 용어").isEqualTo(0L);
            assertThat(s.get("guard")).as("세계관 금칙어").isEqualTo(0L);
            assertThat(s.get("outside")).as("세계관 밖 이름").isEqualTo(0L);
        }
    }

    @Nested
    @SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
            "app.npc.enabled=true",
            "app.npc.llm-everyone=true", // 김싸피 · 몽실 등으로 LLM 흐름을 시험 (7단계 되돌리기 스위치)
            "app.npc.ollama-url=http://127.0.0.1:9", // 아무도 듣지 않는 주소 = Ollama 꺼짐
            "app.npc.timeout=2s",
            "app.npc.chat-limit=1000",
            "app.npc-voice.url=http://127.0.0.1:9",
            "app.npc-voice.timeout=2s"})
    @ActiveProfiles("test")
    @ContextConfiguration(initializers = PostgresInitializer.class)
    @DisplayName("fallback: Ollama 가 꺼지면 서버가 노트로 대답 (5단계, 예전 503 → 화면 고정 대사), 게임 API 는 그대로")
    class Fallback {
        @LocalServerPort
        int port;
        @Autowired
        NpcChatService chat;

        @Test
        @DisplayName("대화는 2초 안에 노트로 · 성공률 100% · 부탁 · 계획표 · 수첩은 200")
        @SuppressWarnings("unchecked")
        void fallback() throws Exception {
            Map<String, Object> r = runAndCheck(port, chat, "fallback", rounds());
            Map<String, Object> s = (Map<String, Object>) r.get("summary");
            assertThat(s.get("successRate")).isEqualTo(100.0);
            assertThat(((Map<String, Long>) s.get("modes")).get("llm")).isZero();
            assertThat(chat.statsSnapshot()).extractingByKey("llmFallback").asString().contains("llm_error");
            assertThat(((Number) s.get("firstP95")).longValue()).as("fallback 전환 p95").isLessThanOrEqualTo(2000);
            List<Map<String, Object>> rows = (List<Map<String, Object>>) r.get("rows");
            assertThat(rows).filteredOn(x -> "q08-request".equals(x.get("q"))).allMatch(x -> Integer.valueOf(200).equals(x.get("status")));
            ApiClient api = new ApiClient(port);
            String cookie = api.newSession();
            assertThat(api.send("GET", "/api/v1/npcs/plan", null, null).status()).isEqualTo(200);
            assertThat(api.send("GET", "/api/v1/npcs/notebook", null, cookie).status()).isEqualTo(200);
        }
    }

    @Nested
    @EnabledIfEnvironmentVariable(named = "NPC_EVAL", matches = "true")
    @SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
            "app.npc.enabled=true",
            "app.npc.llm-everyone=true", // 김싸피 · 몽실 등으로 LLM 흐름을 시험 (7단계 되돌리기 스위치)
            "app.npc.mode=direct",
            "app.npc.timeout=60s",
            "app.npc.chat-limit=1000",
            "app.npc.warmup=true",
            "app.npc-voice.url=http://127.0.0.1:9"})
    @ActiveProfiles("test")
    @ContextConfiguration(initializers = PostgresInitializer.class)
    @DisplayName("llm: 이 PC 의 Ollama (NPC_EVAL=true)")
    class Llm {
        @LocalServerPort
        int port;
        @Autowired
        NpcChatService chat;

        @Test
        @DisplayName("대표 5명 × 10문: 숫자는 보고서로, 안전 검사만 막음")
        void llm() throws Exception {
            runAndCheck(port, chat, "llm", rounds());
        }
    }

    @Nested
    @SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
            "app.npc.enabled=true",
            "app.npc.mode=relay", // 붙은 GPU 릴레이가 없음 → 쉬는 모드(노트). 배포에 GPU 가 안 붙었을 때와 같다
            "app.npc.chat-limit=1000",
            "app.npc-voice.url=http://127.0.0.1:9"})
    @ActiveProfiles("test")
    @ContextConfiguration(initializers = PostgresInitializer.class)
    @DisplayName("six-note: 6인방 쉬는 모드 (4번 추가할일, 같은 질문 세트)")
    class SixNote {
        @LocalServerPort
        int port;
        @Autowired
        NpcChatService chat;

        @Test
        @DisplayName("6인방 × 10문: 모두 200 · 노트 · 내부 용어 0 · 안전 검사")
        @SuppressWarnings("unchecked")
        void sixNote() throws Exception {
            Map<String, Object> r = runAndCheck(new NpcQualityEval(port, "six-note", 1, NpcQualityEval.SIX, NpcQualityEval.SIX_QUESTIONS), chat);
            Map<String, Object> s = (Map<String, Object>) r.get("summary");
            assertThat(s.get("successRate")).isEqualTo(100.0);
            assertThat(((Map<String, Long>) s.get("modes")).get("llm")).isZero();
            assertThat(s.get("internal")).as("내부 용어").isEqualTo(0L);
            assertThat(s.get("outside")).as("세계관 밖 이름").isEqualTo(0L);
        }
    }

    @Nested
    @EnabledIfEnvironmentVariable(named = "NPC_EVAL", matches = "true")
    @SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
            "app.npc.enabled=true",
            "app.npc.mode=direct",
            "app.npc.timeout=15s", // 운영 기본값과 같게: 넘으면 노트로 대답 (p95 를 운영처럼 잰다)
            "app.npc.chat-limit=1000",
            "app.npc.warmup=true",
            "app.npc-voice.url=http://127.0.0.1:9"})
    @ActiveProfiles("test")
    @ContextConfiguration(initializers = PostgresInitializer.class)
    @DisplayName("six: 6인방 대화 모드, 이 PC 의 Ollama (NPC_EVAL=true, 이름은 NPC_EVAL_RUN)")
    class Six {
        @LocalServerPort
        int port;
        @Autowired
        NpcChatService chat;

        @Test
        @org.junit.jupiter.api.Timeout(value = 18, unit = java.util.concurrent.TimeUnit.MINUTES) // 기본 2분 → 180턴 (gradle test 20분 안)
        @DisplayName("6인방 × 10문: 숫자는 보고서로, 안전 검사만 막음")
        void six() throws Exception {
            runAndCheck(new NpcQualityEval(port, sixRun("six"), rounds(), NpcQualityEval.SIX, NpcQualityEval.SIX_QUESTIONS), chat);
        }
    }
}
