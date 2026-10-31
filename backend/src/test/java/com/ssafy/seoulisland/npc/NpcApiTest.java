package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;

/**
 * LLM NPC 대화 API 를 실제 서블릿 · 보안 필터 · 세션으로 확인한다.
 * Ollama 는 아무도 듣지 않는 주소로 두어, 꺼져 있을 때 게임이 아니라 이 API 만 503 이 되는지 본다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "app.npc.enabled=true",
        "app.npc.ollama-url=http://127.0.0.1:9",
        "app.npc.timeout=2s",
        "app.npc-voice.url=http://127.0.0.1:9",
        "app.npc-voice.timeout=2s"})
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class NpcApiTest {

    @LocalServerPort
    int port;

    static Map<String, Object> say(String message) {
        return Map.of("message", message, "history", List.of());
    }

    @Test
    @DisplayName("손님은 401 AUTH_REQUIRED")
    void 손님_거부() {
        Res res = new ApiClient(port).send("POST", "/api/v1/npcs/rangi/chat", say("안녕"), null);
        assertThat(res.status()).isEqualTo(401);
        assertThat(res.code()).isEqualTo("AUTH_REQUIRED");
    }

    @Test
    @DisplayName("하루 계획표 · 혼잣말 묶음은 손님도 (모든 화면이 같은 주민) · 대화 멈춤은 회원만 · 너무 먼 날 400")
    void 계획표() {
        ApiClient api = new ApiClient(port);
        Res plan = api.send("GET", "/api/v1/npcs/plan", null, null);
        assertThat(plan.status()).isEqualTo(200);
        assertThat(plan.body()).containsKeys("day", "now", "holds", "linesVersion", "days");
        long day = ((Number) plan.body().get("day")).longValue();
        assertThat(api.send("GET", "/api/v1/npcs/plan?day=" + (day + 9), null, null).code()).isEqualTo("INVALID_DAY");
        Res lines = api.send("GET", "/api/v1/npcs/lines", null, null);
        assertThat(lines.status()).isEqualTo(200);
        assertThat(lines.body()).containsEntry("version", plan.body().get("linesVersion"));
        assertThat(api.send("POST", "/api/v1/npcs/rangi/hold", null, null).code()).isEqualTo("AUTH_REQUIRED");
        String cookie = api.newSession();
        Res hold = api.send("POST", "/api/v1/npcs/rangi/hold", null, cookie);
        assertThat(hold.status()).isEqualTo(200);
        assertThat(hold.body()).containsEntry("held", true);
    }

    @Test
    @DisplayName("6인방 목소리 프로필은 손님도 받는다 (4번 작업 2단계)")
    void 목소리_프로필() {
        Res res = new ApiClient(port).send("GET", "/api/v1/npcs/voices", null, null);
        assertThat(res.status()).isEqualTo(200);
        assertThat(res.body().get("voices")).asInstanceOf(org.assertj.core.api.InstanceOfAssertFactories.MAP).containsOnlyKeys("seohyun", "yujin", "dohyun", "woojoo", "seoa", "jinuk");
    }

    @Test
    @DisplayName("회원: 모르는 NPC 404 · 빈 말 400 · Ollama 가 꺼져 있으면 200 쉬는 모드 노트 (5단계, 예전 503)")
    void 회원_검사와_LLM_꺼짐() {
        ApiClient api = new ApiClient(port);
        String cookie = api.newSession();

        assertThat(api.send("POST", "/api/v1/npcs/nobody/chat", say("안녕"), cookie).code()).isEqualTo("NPC_NOT_FOUND");
        assertThat(api.send("POST", "/api/v1/npcs/rangi/chat", say(" "), cookie).code()).isEqualTo("INVALID_MESSAGE");
        Res down = api.send("POST", "/api/v1/npcs/rangi/chat", say("안녕"), cookie);
        assertThat(down.status()).isEqualTo(200);
        assertThat(down.body()).containsEntry("mode", "rest");
        assertThat(String.valueOf(down.body().get("note"))).startsWith("rangi.");
    }

    @Test
    @DisplayName("버튼 행동: 손님 401 · 모르는 행동 400 · [잘 있어]는 Ollama 가 꺼져 있어도 된다 · 섬에 없으면 차엔 못 탐(거절 대사)")
    void 버튼_행동() {
        ApiClient api = new ApiClient(port);
        assertThat(api.send("POST", "/api/v1/npcs/rangi/act", Map.of("action", "end"), null).code()).isEqualTo("AUTH_REQUIRED");
        String cookie = api.newSession();
        assertThat(api.send("POST", "/api/v1/npcs/rangi/act", Map.of("action", "fly"), cookie).code()).isEqualTo("INVALID_ACTION");
        Res end = api.send("POST", "/api/v1/npcs/rangi/act", Map.of("action", "end"), cookie);
        assertThat(end.status()).isEqualTo(200);
        assertThat(end.body()).containsEntry("ok", true).containsEntry("end", true).containsEntry("walk", "end");
        Res ride = api.send("POST", "/api/v1/npcs/rangi/act", Map.of("action", "go_ride", "place", "namsan", "clock", "12:00"), cookie);
        assertThat(ride.status()).isEqualTo(200);
        assertThat(ride.body()).containsEntry("ok", false).containsEntry("walk", "none");
    }

    @Test
    @DisplayName("목소리: 받은 적 없는 대사 id 는 404 (아무 글이나 랑이 목소리로 읽게 할 수 없음)")
    void 모르는_대사_목소리_거부() {
        ApiClient api = new ApiClient(port);
        String cookie = api.newSession();
        assertThat(api.send("GET", "/api/v1/npcs/rangi/speech/" + java.util.UUID.randomUUID(), null, cookie).code())
                .isEqualTo("SPEECH_NOT_FOUND");
    }
}
