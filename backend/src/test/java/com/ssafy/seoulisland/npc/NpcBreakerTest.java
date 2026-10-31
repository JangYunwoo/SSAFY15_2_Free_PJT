package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.npc.NpcChatService.ChatReply;
import com.ssafy.seoulisland.npc.NpcChatService.ChatRequest;
import com.ssafy.seoulisland.npc.NpcChatServiceTest.FakeLlm;
import com.ssafy.seoulisland.npc.NpcChatServiceTest.FakeMemory;
import com.ssafy.seoulisland.npc.NpcChatServiceTest.FakeStage;
import com.ssafy.seoulisland.npc.NpcLlm.NpcLlmException;

/** 5단계 장애 대응: LLM 장애면 노트로 · 잇단 장애면 회로 차단기가 LLM 을 건너뜀 · 시간이 지나면 시험 한 번 → 자동 복귀 */
class NpcBreakerTest {

    static final class MutableClock extends Clock {
        Instant now = Instant.parse("2026-10-26T03:00:00Z");

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    }

    @Test
    @DisplayName("차단기: 3번 잇달아 실패하면 열림 · 30초 동안 막음 · 그 뒤 한 말만 시험 · 성공하면 닫힘 · 실패하면 다시 열림")
    void 차단기_상태() {
        MutableClock clock = new MutableClock();
        NpcBreaker b = new NpcBreaker(clock);
        assertThat(b.allow()).isTrue();
        b.failure("llm_error");
        b.failure("llm_error");
        assertThat(b.state()).isEqualTo(NpcBreaker.CLOSED);
        b.failure("llm_error");
        assertThat(b.state()).isEqualTo(NpcBreaker.OPEN);
        assertThat(b.allow()).isFalse();
        assertThat(b.wouldAllow()).isFalse();

        clock.now = clock.now.plus(NpcBreaker.OPEN_FOR);
        assertThat(b.state()).isEqualTo(NpcBreaker.HALF_OPEN);
        assertThat(b.allow()).as("시험 한 말").isTrue();
        assertThat(b.allow()).as("시험 중엔 다른 말은 노트").isFalse();
        b.failure("llm_error");
        assertThat(b.state()).as("시험 실패 → 다시 열림").isEqualTo(NpcBreaker.OPEN);

        clock.now = clock.now.plus(NpcBreaker.OPEN_FOR);
        assertThat(b.allow()).isTrue();
        b.success();
        assertThat(b.state()).isEqualTo(NpcBreaker.CLOSED);
        assertThat(b.allow()).isTrue();
        assertThat(b.snapshot()).containsEntry("opened", 2L).containsEntry("lastReason", "llm_error");

        // 시험 말이 끊겨 결과가 없으면 PROBE_FOR 뒤 다른 말로 다시 시험
        NpcBreaker c = new NpcBreaker(clock);
        c.failure("x");
        c.failure("x");
        c.failure("x");
        clock.now = clock.now.plus(NpcBreaker.OPEN_FOR);
        assertThat(c.allow()).isTrue();
        assertThat(c.allow()).isFalse();
        clock.now = clock.now.plus(NpcBreaker.PROBE_FOR);
        assertThat(c.allow()).isTrue();
    }

    @Test
    @DisplayName("Ollama 꺼짐: 3번은 LLM 을 불러 실패 → 노트, 그다음부터는 LLM 을 안 부르고 바로 노트 · 복구되면 30초 뒤 자동 LLM 복귀")
    void 장애와_복구() {
        AtomicBoolean down = new AtomicBoolean(true);
        FakeLlm llm = new FakeLlm(m -> {
            if (down.get()) {
                throw new NpcLlmException("연결 거부", null);
            }
            return "{\"emotion\":\"happy\",\"speech\":\"다시 왔구나.\",\"memory\":\"\"}";
        });
        FakeMemory memory = new FakeMemory();
        NpcChatService svc = NpcChatServiceTest.service(llm, true, 1000, new FakeStage(), memory);
        PlayerPrincipal me = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "주민하나");

        for (int i = 0; i < NpcBreaker.THRESHOLD; i++) {
            ChatReply r = svc.chat(me, "rangi", new ChatRequest("안녕", List.of()));
            assertThat(r.mode()).isEqualTo(NpcChatService.REST);
        }
        assertThat(llm.calls).hasSize(NpcBreaker.THRESHOLD);
        assertThat(svc.breakerStatus()).containsEntry("state", NpcBreaker.OPEN);
        for (int i = 0; i < 5; i++) {
            long t0 = System.nanoTime();
            ChatReply r = svc.chat(me, "rangi", new ChatRequest("뭐 해?", List.of()));
            assertThat(r.mode()).isEqualTo(NpcChatService.REST);
            assertThat(Duration.ofNanos(System.nanoTime() - t0)).as("열린 동안 바로 노트").isLessThan(Duration.ofMillis(500));
        }
        assertThat(llm.calls).as("열린 동안 LLM 을 안 부름").hasSize(NpcBreaker.THRESHOLD);
        assertThat(svc.mode(me)).isEqualTo(NpcChatService.REST);

        down.set(false); // 릴레이 · Ollama 복구
        memory.now = memory.now.plus(NpcBreaker.OPEN_FOR);
        ChatReply back = svc.chat(me, "rangi", new ChatRequest("안녕", List.of()));
        assertThat(back.mode()).isEqualTo(NpcChatService.TALK);
        assertThat(back.speech()).isEqualTo("다시 왔구나.");
        assertThat(svc.breakerStatus()).containsEntry("state", NpcBreaker.CLOSED);
        assertThat(svc.seatStatus()).containsEntry("breaker", NpcBreaker.CLOSED);
    }

    @Test
    @DisplayName("모델 형식 오류는 차단기에 세지 않는다 (모델은 살아 있음)")
    void 형식_오류는_장애가_아님() {
        FakeLlm llm = new FakeLlm(m -> "어흥");
        NpcChatService svc = NpcChatServiceTest.service(llm, true, 1000);
        PlayerPrincipal me = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "주민하나");
        for (int i = 0; i < 5; i++) {
            svc.chat(me, "rangi", new ChatRequest("안녕", List.of()));
        }
        assertThat(svc.breakerStatus()).containsEntry("state", NpcBreaker.CLOSED);
        assertThat(llm.calls).hasSize(5 * NpcChatService.MAX_ATTEMPTS);
    }
    @Test
    @DisplayName("실제 HTTP: 연결은 받고 대답이 없는 Ollama(시간 초과) · 연결 거부 → 제한 시간 안에 노트, 3번 뒤엔 바로 노트")
    void 실제_시간초과와_연결거부() throws Exception {
        try (java.net.ServerSocket blackhole = new java.net.ServerSocket(0)) {
            Thread accept = new Thread(() -> {
                java.util.List<java.net.Socket> held = new java.util.ArrayList<>();
                try {
                    while (!blackhole.isClosed()) {
                        held.add(blackhole.accept()); // 받기만 하고 아무 대답도 안 함
                    }
                } catch (java.io.IOException ignored) {
                    // 테스트 끝
                }
            });
            accept.setDaemon(true);
            accept.start();
            for (String url : List.of("http://127.0.0.1:" + blackhole.getLocalPort(), "http://127.0.0.1:9")) {
                NpcProperties props = new NpcProperties(true, url, null, Duration.ofSeconds(1), 1000, Duration.ofMinutes(1), null, false);
                OllamaNpcLlm llm = new OllamaNpcLlm(props, NpcChatServiceTest.JSON);
                NpcChatService svc = new NpcChatService(props, llm, NpcChatServiceTest.JSON, new FakeStage(), new FakeMemory(), Clock.systemUTC());
                svc.llmEveryone(true);
                PlayerPrincipal me = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "주민하나");
                for (int i = 0; i < NpcBreaker.THRESHOLD; i++) {
                    long t0 = System.nanoTime();
                    ChatReply r = svc.chat(me, "fish", new ChatRequest("안녕", List.of()));
                    assertThat(r.mode()).as(url).isEqualTo(NpcChatService.REST);
                    // 멈춘 Ollama: 말 벡터(제한 시간까지) + 대답(제한 시간) = 2초 + 여유
                    assertThat(Duration.ofNanos(System.nanoTime() - t0)).as(url + " 제한 시간(1초) × 2 + 여유").isLessThan(Duration.ofMillis(3500));
                }
                long t0 = System.nanoTime();
                assertThat(svc.chat(me, "fish", new ChatRequest("뭐 해?", List.of())).mode()).isEqualTo(NpcChatService.REST);
                assertThat(Duration.ofNanos(System.nanoTime() - t0)).as(url + " 차단기가 열린 뒤엔 바로").isLessThan(Duration.ofMillis(300));
                assertThat(svc.breakerStatus()).containsEntry("state", NpcBreaker.OPEN);
            }
        }
    }
}

