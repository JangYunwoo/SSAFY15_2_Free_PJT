package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Supplier;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.npc.NpcLlm.Message;
import com.ssafy.seoulisland.npc.NpcLlm.NpcLlmException;

/** relay 모드: 질문을 줄에 세우고 GPU PC 릴레이가 가져가 답한다. 릴레이가 없으면 기다리지 않는다 */
class NpcRelayTest {

    @Test void seat_readiness_expires_and_does_not_let_a_cold_relay_steal_work() throws Exception {
        var now = new java.util.concurrent.atomic.AtomicReference<>(java.time.Instant.parse("2026-11-14T00:00:00Z"));
        java.time.Clock clock = new java.time.Clock() {
            public java.time.ZoneId getZone() { return java.time.ZoneOffset.UTC; }
            public java.time.Clock withZone(java.time.ZoneId zone) { return this; }
            public java.time.Instant instant() { return now.get(); }
        };
        NpcRelay r=new NpcRelay(new NpcProperties(true,null,null,Duration.ofSeconds(3),20,null,null,false),clock);
        r.claim("ready-seat",List.of("seat"),Duration.ZERO,Duration.ZERO);
        r.seatReadiness("ready-seat","qwen3:8b",true);
        var response=async(()->r.seat(ASK,Map.of("model","qwen3:8b"),Duration.ofSeconds(2)));
        assertThat(r.claim("cold-seat",List.of("seat"),Duration.ZERO,Duration.ofMillis(40))).isEmpty();
        r.seatReadiness("cold-seat","other-model",true);
        assertThat(r.claim("cold-seat",List.of("seat"),Duration.ZERO,Duration.ofMillis(40))).isEmpty();
        var job=r.claim("ready-seat",List.of("seat"),Duration.ZERO,Duration.ofSeconds(1)).orElseThrow();
        r.finish(job.id(),"{\"type\":\"undo\"}");
        assertThat(response.get(1,TimeUnit.SECONDS)).isEqualTo("{\"type\":\"undo\"}");
        now.set(now.get().plusSeconds(31));
        // Polling alone must not renew model initialization readiness.
        r.claim("ready-seat",List.of("seat"),Duration.ZERO,Duration.ZERO);
        assertThat(r.seatReady("qwen3:8b")).isFalse();
        r.seatReadiness("ready-seat","qwen3:8b",true);
        assertThat(r.seatReady("qwen3:8b")).isTrue();
        assertThatThrownBy(()->r.seatReadiness("bad/id","qwen3:8b",true)).isInstanceOf(com.ssafy.seoulisland.global.error.ApiV1Exception.class);
    }

    @Test void seatLaneIsSeparateFromNpcAndPlannerAndExpires() throws Exception {
        NpcRelay r=relay(Duration.ofSeconds(1));
        r.claim("seat-only",List.of("seat"),Duration.ZERO,Duration.ZERO);
        assertThat(r.seatReady("qwen3:8b")).isFalse();
        r.seatReadiness("seat-only","qwen3:8b",true);
        assertThat(r.seatReady("qwen3:8b")).isTrue();
        assertThat(r.seatReady("other")).isFalse();
        assertThat(r.planReady()).isFalse(); assertThat(r.capacity()).isZero();
        var result=async(()->r.seat(ASK,Map.of("model","qwen3:8b","options",Map.of()),Duration.ofSeconds(2)));
        assertThat(r.claim("ordinary",List.of("chat","plan"),Duration.ZERO,Duration.ofMillis(30))).isEmpty();
        var job=r.claim("seat-only",List.of("seat"),Duration.ZERO,Duration.ofSeconds(1)).orElseThrow();
        assertThat(r.payload(job)).containsEntry("purpose","vehicle_seat_v1").containsEntry("kind","seat");
        r.finish(job.id(),"{\"type\":\"undo\"}");
        assertThat(result.get(1,TimeUnit.SECONDS)).isEqualTo("{\"type\":\"undo\"}");
        r.seatReadiness("seat-only","qwen3:8b",false);
        assertThat(r.seatReady("qwen3:8b")).isFalse();
        assertThatThrownBy(()->r.seat(ASK,Map.of(),Duration.ofMillis(30))).isInstanceOf(NpcLlmException.class);
    }

    /**
     * 기다리는 claim · complete 를 돌릴 전용 스레드. 공용 ForkJoin 풀은 코어가 적은 CI 에서 스레드가 하나뿐이라
     * 5초 기다리는 보조 PC claim 이 그 스레드를 잡으면 나머지가 못 돌아 보조 claim 이 빈손으로 끝났다 (backupWaitsForMain, CI 에서만 실패)
     */
    static final ExecutorService POOL = Executors.newCachedThreadPool(run -> {
        Thread t = new Thread(run, "npc-relay-test");
        t.setDaemon(true);
        return t;
    });

    static <T> CompletableFuture<T> async(Supplier<T> work) {
        return CompletableFuture.supplyAsync(work, POOL);
    }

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
        CompletableFuture<String> asked = async(() -> r.complete(ASK));

        NpcRelay.Job job = r.claim(Duration.ofSeconds(5)).orElseThrow();
        assertThat(r.payload(job)).containsEntry("model", NpcProperties.DEFAULT_MODEL).containsEntry("messages", ASK)
                .containsEntry("options", OllamaNpcLlm.OPTIONS).doesNotContainKey("format"); // 기본 모델(Kanana)은 형식 강제를 못 한다
        assertThat(r.finish(job.id(), "{\"speech\":\"어흥\"}")).isTrue();
        assertThat(asked.get(5, TimeUnit.SECONDS)).isEqualTo("{\"speech\":\"어흥\"}");
        assertThat(r.finish(job.id(), "또")).isFalse(); // 끝난 작업은 다시 못 끝냄
    }

    @Test
    @DisplayName("목소리 작업(stt · tts)도 같은 줄로: 작업 내용이 그대로 가고 릴레이의 결과가 돌아온다")
    void voiceJobs() throws Exception {
        NpcRelay r = relay(Duration.ofSeconds(10));
        r.claim(Duration.ZERO);
        CompletableFuture<java.util.Map<String, Object>> heard = async(
                () -> r.voice("stt", java.util.Map.of("audio", "AAAA", "contentType", "audio/webm"), Duration.ofSeconds(5)));
        NpcRelay.Job job = r.claim(Duration.ofSeconds(5)).orElseThrow();
        assertThat(r.payload(job)).containsEntry("kind", "stt").containsEntry("audio", "AAAA").doesNotContainKey("model");
        r.finish(job.id(), java.util.Map.of("text", "안녕 랑이야"));
        assertThat(heard.get(5, TimeUnit.SECONDS)).containsEntry("text", "안녕 랑이야");

        CompletableFuture<String> asked = async(() -> r.complete(ASK));
        NpcRelay.Job chat = r.claim(Duration.ofSeconds(5)).orElseThrow();
        assertThat(r.payload(chat)).containsEntry("kind", "chat").containsKey("model");
        r.finish(chat.id(), "{}");
        assertThat(asked.get(5, TimeUnit.SECONDS)).isEqualTo("{}");
    }

    @Test
    @DisplayName("형식을 강제할 수 있는 모델(qwen3 등)만 작업에 JSON schema 를 넣는다")
    void formatOnlyForStructuredModels() throws Exception {
        assertThat(OllamaNpcLlm.structured(NpcProperties.DEFAULT_MODEL)).isFalse();
        assertThat(OllamaNpcLlm.structured("qwen3:8b")).isTrue();
        NpcRelay r = new NpcRelay(new NpcProperties(true, null, "qwen3:8b", Duration.ofSeconds(10), 20, null, null, false));
        r.claim(Duration.ZERO);
        CompletableFuture<String> asked = async(() -> r.complete(ASK));
        NpcRelay.Job job = r.claim(Duration.ofSeconds(5)).orElseThrow();
        assertThat(r.payload(job)).containsEntry("model", "qwen3:8b").containsEntry("format", OllamaNpcLlm.FORMAT);
        r.finish(job.id(), "{}");
        asked.get(5, TimeUnit.SECONDS);
    }

    @Test
    @DisplayName("생각(think) 작업은 qwen3 여도 NPC 대화 형식을 안 붙인다 → AgentMind 가 pick 을 읽는다 (대화 작업은 그대로 형식 있음)")
    void thinkHasNoNpcFormat() throws Exception {
        NpcRelay r = new NpcRelay(new NpcProperties(true, null, "qwen3:8b", Duration.ofSeconds(10), 20, null, null, false));
        r.claim(Duration.ZERO);
        CompletableFuture<String> thought = async(() -> r.think(ASK));
        NpcRelay.Job job = r.claim(Duration.ofSeconds(5)).orElseThrow();
        assertThat(job.low()).isTrue();
        assertThat(r.payload(job)).containsEntry("model", "qwen3:8b").containsEntry("messages", ASK).doesNotContainKey("format");
        r.finish(job.id(), "{\"pick\": \"fish\", \"why\": \"배고파서\"}");
        String raw = thought.get(5, TimeUnit.SECONDS);
        assertThat(tools.jackson.databind.json.JsonMapper.builder().build().readTree(raw).path("pick").asString()).isEqualTo("fish");

        CompletableFuture<String> asked = async(() -> r.complete(ASK));
        NpcRelay.Job chat = r.claim(Duration.ofSeconds(5)).orElseThrow();
        assertThat(r.payload(chat)).containsEntry("format", OllamaNpcLlm.FORMAT);
        r.finish(chat.id(), "{}");
        asked.get(5, TimeUnit.SECONDS);
    }

    @Test
    @DisplayName("kanana 는 대화 · 생각 작업 모두 형식을 안 붙인다 (기존 동작)")
    void kananaNeverFormats() throws Exception {
        NpcRelay r = relay(Duration.ofSeconds(10));
        r.claim(Duration.ZERO);
        CompletableFuture<String> thought = async(() -> r.think(ASK));
        NpcRelay.Job job = r.claim(Duration.ofSeconds(5)).orElseThrow();
        assertThat(r.payload(job)).containsEntry("model", NpcProperties.DEFAULT_MODEL).doesNotContainKey("format");
        r.finish(job.id(), "{\"pick\": \"rest\"}");
        thought.get(5, TimeUnit.SECONDS);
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
        CompletableFuture<String> asked = async(() -> r2.complete(ASK));
        NpcRelay.Job job = r2.claim(Duration.ofSeconds(5)).orElseThrow();
        assertThat(r2.fail(job.id(), "OllamaDown")).isTrue();
        assertThatThrownBy(() -> asked.get(5, TimeUnit.SECONDS)).hasCauseInstanceOf(NpcLlmException.class);
    }

    static final List<String> CHAT = List.of("chat");
    static final List<String> VOICE = List.of("stt", "tts");

    static CompletableFuture<Optional<NpcRelay.Job>> claimAsync(NpcRelay r, String relayId, List<String> kinds, Duration minAge) {
        return async(() -> {
            try {
                return r.claim(relayId, kinds, minAge, Duration.ofSeconds(5));
            } catch (InterruptedException e) {
                throw new IllegalStateException(e);
            }
        });
    }

    @Test
    @DisplayName("낮은 줄 (설계 ai-npc-world 8-3, S7): 주민 생각(think)은 먼저 와 있어도 플레이어 대화가 줄에 있으면 대화를 먼저 가져간다 · 생각 줄은 2개까지")
    void thinkWaitsBehindChat() throws Exception {
        NpcRelay r = relay(Duration.ofSeconds(10));
        r.claim("desk", CHAT, Duration.ZERO, Duration.ZERO);
        CompletableFuture<String> thought = async(() -> r.think(List.of(new NpcLlm.Message("user", "다음에 뭐 하지?"))));
        Thread.sleep(150);
        CompletableFuture<String> talked = async(() -> r.complete(List.of(new NpcLlm.Message("user", "안녕"))));
        Thread.sleep(150);
        NpcRelay.Job first = r.claim("desk", CHAT, Duration.ZERO, Duration.ofSeconds(2)).orElseThrow();
        assertThat(first.low()).as("대화가 먼저").isFalse();
        r.finish(first.id(), "응 안녕");
        assertThat(talked.get(5, TimeUnit.SECONDS)).isEqualTo("응 안녕");
        NpcRelay.Job second = r.claim("desk", CHAT, Duration.ZERO, Duration.ofSeconds(2)).orElseThrow();
        assertThat(second.low()).as("그다음 생각").isTrue();
        r.finish(second.id(), "{\"pick\": \"x\"}");
        assertThat(thought.get(5, TimeUnit.SECONDS)).contains("pick");
    }

    @Test
    @DisplayName("여러 PC: 각자 할 수 있는 종류만 받는다 (npc-voice 없는 PC 는 목소리 작업을 안 받음)")
    void eachRelayTakesOnlyItsKinds() throws Exception {
        NpcRelay r = relay(Duration.ofSeconds(10));
        r.claim("laptop", CHAT, Duration.ZERO, Duration.ZERO);
        r.claim("desktop", VOICE, Duration.ZERO, Duration.ZERO);

        CompletableFuture<Map<String, Object>> spoken = async(
                () -> r.voice("tts", Map.of("text", "어흥", "speed", 1.2, "pitch", 1.0), Duration.ofSeconds(5)));
        Thread.sleep(200);
        assertThat(r.claim("laptop", CHAT, Duration.ZERO, Duration.ofMillis(200))).isEmpty(); // chat 만 하는 PC 는 못 받음
        NpcRelay.Job job = r.claim("desktop", VOICE, Duration.ZERO, Duration.ofSeconds(5)).orElseThrow();
        assertThat(job.kind()).isEqualTo("tts");
        r.finish(job.id(), Map.of("audio", "AAAA"));
        assertThat(spoken.get(5, TimeUnit.SECONDS)).containsEntry("audio", "AAAA");
    }

    @Test
    @DisplayName("그 종류를 하는 PC 가 없으면 기다리지 않고 바로 실패 (대답 PC 만 있으면 목소리는 브라우저 목소리로)")
    void kindWithoutRelayFailsFast() throws Exception {
        NpcRelay r = relay(Duration.ofSeconds(10));
        r.claim("laptop", CHAT, Duration.ZERO, Duration.ZERO);
        long started = System.nanoTime();
        assertThatThrownBy(() -> r.voice("stt", Map.of("audio", "AAAA"), Duration.ofSeconds(10)))
                .isInstanceOf(NpcLlmException.class).hasMessageContaining("연결돼 있지 않음");
        assertThat(Duration.ofNanos(System.nanoTime() - started)).isLessThan(Duration.ofSeconds(1));
        assertThat(r.online()).isTrue();
    }

    @Test
    @DisplayName("보조 PC 는 다른 PC 가 minAge 안에 안 가져간 작업만 받는다 (빠른 PC 가 놀고 있으면 그쪽이 먼저)")
    void backupWaitsForMain() throws Exception {
        NpcRelay r = relay(Duration.ofSeconds(10));
        r.claim("desktop", CHAT, Duration.ZERO, Duration.ZERO);
        r.claim("laptop", CHAT, Duration.ofMillis(400), Duration.ZERO);

        // 둘 다 기다리는 중: 보조가 먼저 줄을 섰어도 바로 받는 쪽은 desktop
        CompletableFuture<Optional<NpcRelay.Job>> backup = claimAsync(r, "laptop", CHAT, Duration.ofMillis(400));
        Thread.sleep(100);
        CompletableFuture<Optional<NpcRelay.Job>> main = claimAsync(r, "desktop", CHAT, Duration.ZERO);
        Thread.sleep(100);
        CompletableFuture<String> first = async(() -> r.complete(ASK));
        NpcRelay.Job job = main.get(5, TimeUnit.SECONDS).orElseThrow();
        r.finish(job.id(), "desktop 대답");
        assertThat(first.get(5, TimeUnit.SECONDS)).isEqualTo("desktop 대답");

        // desktop 이 바쁘면(안 기다림) 0.4초 뒤 보조가 받는다
        long asked = System.nanoTime();
        CompletableFuture<String> second = async(() -> r.complete(ASK));
        NpcRelay.Job late = backup.get(5, TimeUnit.SECONDS).orElseThrow();
        assertThat(Duration.ofNanos(System.nanoTime() - asked)).isGreaterThanOrEqualTo(Duration.ofMillis(350));
        r.finish(late.id(), "laptop 대답");
        assertThat(second.get(5, TimeUnit.SECONDS)).isEqualTo("laptop 대답");
    }

    @Test
    @DisplayName("PC 하나가 종류별 줄을 따로 돌려도(대답 줄 · 목소리 줄) 모든 종류가 붙어 있는 것으로 본다")
    void oneRelayManyLanes() throws Exception {
        NpcRelay r = relay(Duration.ofSeconds(10));
        r.claim("desk", VOICE, Duration.ZERO, Duration.ZERO);
        r.claim("desk", CHAT, Duration.ZERO, Duration.ZERO); // 대답 줄이 나중에 와도 목소리 줄은 그대로
        CompletableFuture<Map<String, Object>> spoken = async(
                () -> r.voice("tts", Map.of("text", "어흥", "speed", 1.0, "pitch", 1.0), Duration.ofSeconds(5)));
        NpcRelay.Job job = r.claim("desk", VOICE, Duration.ZERO, Duration.ofSeconds(5)).orElseThrow();
        r.finish(job.id(), Map.of("audio", "AAAA"));
        assertThat(spoken.get(5, TimeUnit.SECONDS)).containsEntry("audio", "AAAA");
    }

    @Test
    @DisplayName("자리 = 붙어 있는 대답 PC 들의 자리 합. 느리거나 · GPU 메모리가 모자라거나 · 메모리 부족이 나면 그 PC 는 0, 하나도 없으면 0")
    void capacityFromRelays() throws Exception {
        NpcRelay r = relay(Duration.ofSeconds(10));
        assertThat(r.capacity()).isZero();
        r.claim("desk", CHAT, Duration.ZERO, Duration.ZERO, new NpcRelay.Health("RTX 4060", 8188, 6500, 8, 2, 1300, 2200, false));
        r.claim("laptop", CHAT, Duration.ZERO, Duration.ZERO, new NpcRelay.Health("RTX 4050", 6141, 5000, 3, 0, 2500, null, false));
        assertThat(r.capacity()).isEqualTo(11);
        r.claim("laptop", CHAT, Duration.ZERO, Duration.ZERO, new NpcRelay.Health("RTX 4050", 6141, 5900, 3, 0, 2500, null, false));
        assertThat(r.capacity()).as("메모리 241MB 남음 → 0").isEqualTo(8);
        r.claim("desk", CHAT, Duration.ZERO, Duration.ZERO, new NpcRelay.Health("RTX 4060", 8188, 6500, 8, 2, 5200, 2200, false));
        assertThat(r.capacity()).as("대답 5.2초 → 0").isZero();
        r.claim("desk", CHAT, Duration.ZERO, Duration.ZERO, new NpcRelay.Health("RTX 4060", 8188, 6500, 8, 2, 1300, 2200, true));
        assertThat(r.capacity()).as("메모리 부족").isZero();
        r.claim("old", CHAT, Duration.ZERO, Duration.ZERO); // 상태를 안 보내는 예전 릴레이
        assertThat(r.capacity()).isEqualTo(NpcRelay.DEFAULT_SLOTS);

        r.claim("desk", VOICE, Duration.ZERO, Duration.ZERO, new NpcRelay.Health("RTX 4060", 8188, 6500, 8, 2, 1300, 2200, false));
        assertThat(r.voiceCapacity()).isEqualTo(2);
        assertThat(r.voiceSlow()).isFalse();
        r.claim("desk", VOICE, Duration.ZERO, Duration.ZERO, new NpcRelay.Health("RTX 4060", 8188, 6500, 8, 2, 1300, 4100, false));
        assertThat(r.voiceSlow()).isTrue();
        assertThat(r.relayList()).extracting(m -> m.get("name")).contains("desk", "laptop", "old");
    }

    @Test
    @DisplayName("릴레이별 판: 작업에는 기본 이름 + 모델 계열, 릴레이가 알려 준 실제 판은 관리자 목록에 (설계 server-scale C-4)")
    void reportedModel() throws Exception {
        assertThat(NpcRelay.family(NpcProperties.DEFAULT_MODEL)).isEqualTo("kanana-1.5-8b");
        assertThat(NpcRelay.family("hf.co/DevQuasar/kakaocorp.kanana-1.5-8b-instruct-2505-GGUF:Q3_K_M")).isEqualTo("kanana-1.5-8b");
        assertThat(NpcRelay.family("qwen3:8b")).isEqualTo("qwen3");
        assertThat(NpcRelay.family("llama3.1:8b")).isEqualTo("llama3.1");

        NpcRelay r = relay(Duration.ofSeconds(10));
        String q3 = "hf.co/DevQuasar/kakaocorp.kanana-1.5-8b-instruct-2505-GGUF:Q3_K_M";
        r.claim("laptop", CHAT, Duration.ZERO, Duration.ZERO, new NpcRelay.Health("RTX 4050", 6141, 4800, 3, 0, 1800, null, false, q3));
        r.claim("desk", CHAT, Duration.ZERO, Duration.ZERO, new NpcRelay.Health("RTX 4060", 8188, 6500, 8, 2, 1300, 2200, false));
        assertThat(r.relayList()).filteredOn(m -> "laptop".equals(m.get("name"))).singleElement().satisfies(m -> assertThat(m).containsEntry("model", q3));
        assertThat(r.relayList()).filteredOn(m -> "desk".equals(m.get("name"))).singleElement().satisfies(m -> assertThat(m.get("model")).isNull());

        CompletableFuture<String> asked = async(() -> r.complete(ASK));
        NpcRelay.Job job = r.claim("laptop", CHAT, Duration.ZERO, Duration.ofSeconds(5), null).orElseThrow();
        assertThat(r.payload(job)).containsEntry("model", NpcProperties.DEFAULT_MODEL).containsEntry("modelFamily", "kanana-1.5-8b");
        r.finish(job.id(), "{}");
        asked.get(5, TimeUnit.SECONDS);
    }

    @Test
    @DisplayName("말 벡터: embed 를 하는 PC 가 만들어 주고, 그런 PC 가 없으면 기다리지 않고 빈 값 (모범 대답 없이 대답)")
    void embedViaRelay() throws Exception {
        NpcRelay r = relay(Duration.ofSeconds(10));
        r.claim("desk", CHAT, Duration.ZERO, Duration.ZERO);
        long started = System.nanoTime();
        assertThat(r.embed("밥 먹었어?")).isEmpty(); // embed 하는 PC 없음
        assertThat(Duration.ofNanos(System.nanoTime() - started)).isLessThan(Duration.ofSeconds(1));

        r.claim("desk", List.of("embed"), Duration.ZERO, Duration.ZERO);
        CompletableFuture<Optional<float[]>> v = async(() -> r.embed("밥 먹었어?"));
        NpcRelay.Job job = r.claim("desk", List.of("embed"), Duration.ZERO, Duration.ofSeconds(5)).orElseThrow();
        assertThat(r.payload(job)).containsEntry("kind", "embed").containsEntry("text", "밥 먹었어?").containsEntry("model", "bge-m3");
        r.finish(job.id(), Map.of("vector", List.of(0.5, -0.25)));
        assertThat(v.get(5, TimeUnit.SECONDS)).hasValueSatisfying(f -> assertThat(f).containsExactly(0.5f, -0.25f));
    }

    @Test
    @DisplayName("PC 가 실패하면 다른 PC 에 한 번 더 맡긴다 (같은 PC 에는 다시 안 줌). 다른 PC 가 없으면 바로 실패")
    void failedJobGoesToAnotherRelay() throws Exception {
        NpcRelay r = relay(Duration.ofSeconds(10));
        r.claim("desktop", CHAT, Duration.ZERO, Duration.ZERO);
        r.claim("laptop", CHAT, Duration.ZERO, Duration.ZERO);

        CompletableFuture<String> asked = async(() -> r.complete(ASK));
        NpcRelay.Job job = r.claim("desktop", CHAT, Duration.ZERO, Duration.ofSeconds(5)).orElseThrow();
        assertThat(r.fail(job.id(), "OllamaDown", "desktop")).isTrue();
        assertThat(asked).isNotDone();
        assertThat(r.claim("desktop", CHAT, Duration.ZERO, Duration.ofMillis(200))).isEmpty(); // 실패한 PC 는 다시 못 받음
        NpcRelay.Job retried = r.claim("laptop", CHAT, Duration.ZERO, Duration.ofSeconds(5)).orElseThrow();
        assertThat(retried.id()).isEqualTo(job.id());
        r.finish(retried.id(), "laptop 이 대신");
        assertThat(asked.get(5, TimeUnit.SECONDS)).isEqualTo("laptop 이 대신");

        // 혼자 남은 PC 가 실패하면 기다리지 않고 바로 실패
        NpcRelay solo = relay(Duration.ofSeconds(10));
        solo.claim("desktop", CHAT, Duration.ZERO, Duration.ZERO);
        CompletableFuture<String> alone = async(() -> solo.complete(ASK));
        NpcRelay.Job only = solo.claim("desktop", CHAT, Duration.ZERO, Duration.ofSeconds(5)).orElseThrow();
        solo.fail(only.id(), "OllamaDown", "desktop");
        assertThatThrownBy(() -> alone.get(2, TimeUnit.SECONDS)).hasCauseInstanceOf(NpcLlmException.class);
    }

    // ---------- AI 시민 Planner (로컬 Qwen 연결, docs/agents/ai-citizen-local-qwen-connection.md) ----------

    static final Map<String, Object> PLAN_JOB = Map.of("model", "qwen3:8b", "modelFamily", "qwen3", "keepAlive", "10m",
            "format", Map.of("type", "object"), "options", Map.of("temperature", 0, "seed", 42, "num_predict", 400),
            "secret", "버림", "messages", "덮어쓰기 안 됨");

    static final List<String> PLAN = List.of("plan");

    @Test
    @DisplayName("Planner(A안): 판단 전용 PC 가 없으면 바로 실패 — NPC 대화 PC 만 있어도 plan 은 받지 않는다 · planReady false")
    void planOfflineFailsFast() throws Exception {
        NpcRelay r = relay(Duration.ofSeconds(30));
        assertThat(r.planReady()).isFalse();
        r.claim("desktop", CHAT, Duration.ZERO, Duration.ZERO); // NPC 대화 PC
        assertThat(r.planReady()).isFalse();
        long started = System.nanoTime();
        assertThatThrownBy(() -> r.plan(ASK, PLAN_JOB, Duration.ofSeconds(10))).isInstanceOf(NpcLlmException.class).hasMessageContaining("연결돼 있지 않음");
        assertThat(Duration.ofNanos(System.nanoTime() - started)).isLessThan(Duration.ofSeconds(1));
    }

    @Test
    @DisplayName("Planner(A안): 판단 전용 PC 는 NPC 대화 자리 · NPC 릴레이 연결로 세지 않는다 — NPC 대화는 여전히 PC 없음으로 바로 실패")
    void planOnlyRelayIsNotCountedAsNpcRelay() throws Exception {
        NpcRelay r = relay(Duration.ofSeconds(10));
        r.claim("qwenpc", PLAN, Duration.ZERO, Duration.ZERO, new NpcRelay.Health("RTX", 8000, 1000, 4, 2, null, null, false, "qwen3:8b"));
        assertThat(r.planReady()).isTrue();
        assertThat(r.capacity()).isZero();
        assertThat(r.online()).isFalse();
        assertThat(r.voiceCapacity()).isZero();
        assertThatThrownBy(() -> r.complete(ASK)).isInstanceOf(NpcLlmException.class).hasMessageContaining("연결돼 있지 않음");
        assertThatThrownBy(() -> r.think(ASK)).isInstanceOf(NpcLlmException.class);
        assertThat(r.embed("안녕")).isEmpty();
        assertThat(r.relayList()).singleElement().satisfies(m -> assertThat(m).containsEntry("slots", 0).containsEntry("kinds", PLAN));
    }

    @Test
    @DisplayName("Planner(A안): plan 작업은 판단 전용 PC 만 가져간다 (NPC PC · 예전 릴레이는 안 가져감) · 작업에는 모델 · JSON Schema · 고정 옵션 · 메시지만")
    void planJobGoesOnlyToPlanRelay() throws Exception {
        NpcRelay r = relay(Duration.ofSeconds(10));
        r.claim("desktop", CHAT, Duration.ZERO, Duration.ZERO);
        r.claim("qwenpc", PLAN, Duration.ZERO, Duration.ZERO);
        CompletableFuture<String> planned = async(() -> r.plan(ASK, PLAN_JOB, Duration.ofSeconds(5)));
        Thread.sleep(150);
        assertThat(r.claim("desktop", CHAT, Duration.ZERO, Duration.ofMillis(200))).isEmpty(); // NPC 대화 PC 는 plan 을 안 받음
        assertThat(r.claim(Duration.ofMillis(200))).isEmpty();                                  // 예전 릴레이(종류 없이 claim)도 안 받음
        CompletableFuture<String> chat = async(() -> r.complete(ASK));
        NpcRelay.Job npc = r.claim("desktop", CHAT, Duration.ZERO, Duration.ofSeconds(5)).orElseThrow();
        assertThat(npc.kind()).isEqualTo("chat");
        r.finish(npc.id(), "대화");
        NpcRelay.Job job = r.claim("qwenpc", PLAN, Duration.ZERO, Duration.ofSeconds(5)).orElseThrow();
        assertThat(job.kind()).isEqualTo("plan");
        Map<String, Object> payload = r.payload(job);
        assertThat(payload).containsEntry("kind", "plan").containsEntry("model", "qwen3:8b").containsEntry("modelFamily", "qwen3").containsEntry("keepAlive", "10m")
                .containsEntry("format", Map.of("type", "object")).containsEntry("options", Map.of("temperature", 0, "seed", 42, "num_predict", 400))
                .containsEntry("messages", ASK).containsEntry("purpose", "ai_citizen_planner").doesNotContainKey("secret");
        r.finish(job.id(), "{\"schema\":\"home-plan-v1\"}");
        assertThat(planned.get(5, TimeUnit.SECONDS)).isEqualTo("{\"schema\":\"home-plan-v1\"}");
        assertThat(chat.get(5, TimeUnit.SECONDS)).isEqualTo("대화");
    }

    @Test
    @DisplayName("Planner(A안): 판단 PC 가 느려 판단이 시간 초과 · 실패해도 NPC 대화는 NPC PC 가 그대로 받는다 · 판단 줄은 PLAN_MAX 에서 바로 거절")
    void planDelayAndFailureDoNotTouchNpcChat() throws Exception {
        NpcRelay r = relay(Duration.ofSeconds(10));
        r.claim("desktop", CHAT, Duration.ZERO, Duration.ZERO);
        r.claim("qwenpc", PLAN, Duration.ZERO, Duration.ZERO);
        List<CompletableFuture<String>> waiting = new java.util.ArrayList<>();
        for (int i = 0; i < NpcRelay.PLAN_MAX; i++) waiting.add(async(() -> r.plan(ASK, PLAN_JOB, Duration.ofMillis(800))));
        Thread.sleep(150);
        assertThatThrownBy(() -> r.plan(ASK, PLAN_JOB, Duration.ofSeconds(1))).isInstanceOf(NpcLlmException.class).hasMessageContaining("꽉 참");
        // 판단이 밀린 동안에도 NPC 대화는 바로 처리
        CompletableFuture<String> chat = async(() -> r.complete(ASK));
        NpcRelay.Job npc = r.claim("desktop", CHAT, Duration.ZERO, Duration.ofSeconds(5)).orElseThrow();
        r.finish(npc.id(), "대화");
        assertThat(chat.get(5, TimeUnit.SECONDS)).isEqualTo("대화");
        for (CompletableFuture<String> w : waiting)
            assertThatThrownBy(() -> w.get(5, TimeUnit.SECONDS)).hasCauseInstanceOf(NpcLlmException.class).hasMessageContaining("시간 초과");
        // 판단 PC 가 실패를 알려도 NPC 자리 · 연결은 그대로
        CompletableFuture<String> failing = async(() -> r.plan(ASK, PLAN_JOB, Duration.ofSeconds(5)));
        NpcRelay.Job p = r.claim("qwenpc", PLAN, Duration.ZERO, Duration.ofSeconds(5)).orElseThrow();
        r.fail(p.id(), "OllamaDown", "qwenpc");
        assertThatThrownBy(() -> failing.get(5, TimeUnit.SECONDS)).hasCauseInstanceOf(NpcLlmException.class);
        assertThat(r.capacity()).isEqualTo(NpcRelay.DEFAULT_SLOTS);
    }
}
