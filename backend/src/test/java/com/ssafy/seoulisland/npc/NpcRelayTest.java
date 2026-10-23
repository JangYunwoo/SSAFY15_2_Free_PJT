package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.npc.NpcLlm.Message;
import com.ssafy.seoulisland.npc.NpcLlm.NpcLlmException;

/** relay 모드: 질문을 줄에 세우고 GPU PC 릴레이가 가져가 답한다. 릴레이가 없으면 기다리지 않는다 */
class NpcRelayTest {

    static NpcRelay relay(Duration timeout) {
        return new NpcRelay(new NpcProperties(true, null, null, timeout, 20, null, null, false));
    }

    static final List<Message> ASK = List.of(new Message("system", "너는 랑이"), new Message("user", "안녕"));

    @Test
    @DisplayName("릴레이가 한 번도 안 왔으면 기다리지 않고 바로 실패 (NPC 는 고정 대사)")
    void offlineFailsFast() {
        NpcRelay r = relay(Duration.ofSeconds(30));
        long started = System.nanoTime();
        assertThatThrownBy(() -> r.complete(ASK)).isInstanceOf(NpcLlmException.class).hasMessageContaining("연결돼 있지 않음");
        assertThat(Duration.ofNanos(System.nanoTime() - started)).isLessThan(Duration.ofSeconds(1));
        assertThat(r.online()).isFalse();
    }

    @Test
    @DisplayName("릴레이가 가져가서 답하면 그 대답을 돌려준다 (작업에는 Ollama 에 그대로 보낼 모델 · 형식 · 메시지)")
    void relayAnswers() throws Exception {
        NpcRelay r = relay(Duration.ofSeconds(10));
        assertThat(r.claim(Duration.ZERO)).isEmpty(); // 릴레이가 연결됨
        CompletableFuture<String> asked = CompletableFuture.supplyAsync(() -> r.complete(ASK));

        NpcRelay.Job job = r.claim(Duration.ofSeconds(5)).orElseThrow();
        assertThat(r.payload(job)).containsEntry("model", "qwen3:8b").containsEntry("messages", ASK)
                .containsEntry("format", OllamaNpcLlm.FORMAT).containsEntry("options", OllamaNpcLlm.OPTIONS);
        assertThat(r.finish(job.id(), "{\"speech\":\"어흥\"}")).isTrue();
        assertThat(asked.get(5, TimeUnit.SECONDS)).isEqualTo("{\"speech\":\"어흥\"}");
        assertThat(r.finish(job.id(), "또")).isFalse(); // 끝난 작업은 다시 못 끝냄
    }

    @Test
    @DisplayName("목소리 작업(stt · tts)도 같은 줄로: 작업 내용이 그대로 가고 릴레이의 결과가 돌아온다")
    void voiceJobs() throws Exception {
        NpcRelay r = relay(Duration.ofSeconds(10));
        r.claim(Duration.ZERO);
        CompletableFuture<java.util.Map<String, Object>> heard = CompletableFuture.supplyAsync(
                () -> r.voice("stt", java.util.Map.of("audio", "AAAA", "contentType", "audio/webm"), Duration.ofSeconds(5)));
        NpcRelay.Job job = r.claim(Duration.ofSeconds(5)).orElseThrow();
        assertThat(r.payload(job)).containsEntry("kind", "stt").containsEntry("audio", "AAAA").doesNotContainKey("model");
        r.finish(job.id(), java.util.Map.of("text", "안녕 랑이야"));
        assertThat(heard.get(5, TimeUnit.SECONDS)).containsEntry("text", "안녕 랑이야");

        CompletableFuture<String> asked = CompletableFuture.supplyAsync(() -> r.complete(ASK));
        NpcRelay.Job chat = r.claim(Duration.ofSeconds(5)).orElseThrow();
        assertThat(r.payload(chat)).containsEntry("kind", "chat").containsKey("model");
        r.finish(chat.id(), "{}");
        assertThat(asked.get(5, TimeUnit.SECONDS)).isEqualTo("{}");
    }

    @Test
    @DisplayName("릴레이가 실패를 알리거나 시간 안에 못 답하면 실패, 끝난 작업은 다음 claim 에서 건너뛴다")
    void failAndTimeout() throws Exception {
        NpcRelay r = relay(Duration.ofMillis(300));
        r.claim(Duration.ZERO);
        assertThatThrownBy(() -> r.complete(ASK)).isInstanceOf(NpcLlmException.class).hasMessageContaining("시간 초과");
        assertThat(r.claim(Duration.ofMillis(50))).isEmpty(); // 시간 초과된 질문은 줄에서 빠짐

        NpcRelay r2 = relay(Duration.ofSeconds(10));
        r2.claim(Duration.ZERO);
        CompletableFuture<String> asked = CompletableFuture.supplyAsync(() -> r2.complete(ASK));
        NpcRelay.Job job = r2.claim(Duration.ofSeconds(5)).orElseThrow();
        assertThat(r2.fail(job.id(), "OllamaDown")).isTrue();
        assertThatThrownBy(() -> asked.get(5, TimeUnit.SECONDS)).hasCauseInstanceOf(NpcLlmException.class);
    }
}
