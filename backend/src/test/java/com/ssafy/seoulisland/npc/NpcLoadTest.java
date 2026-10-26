package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.File;
import java.lang.management.ManagementFactory;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import tools.jackson.databind.SerializationFeature;
import tools.jackson.databind.json.JsonMapper;

import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;

/**
 * 7단계 동시 대화 부하 · 장애 복구 (NPC_LOAD=true, 이 PC 의 Ollama 가 필요). 운영과 같은 길:
 * 백엔드(relay 모드 · 자리 · 차단기 · 노트 대체) ← 실제 {@code npc-relay/relay.py} ← 로컬 Ollama.
 * 동시 1 · 5 · 10 · 20 명이 각자 2~5초 생각하며 말을 걸고, 마지막엔 5명이 말하는 도중 릴레이를 껐다 켠다.
 * 결과: {@code backend/build/npc-eval/load/load.{json,md}}. 노트북 성능 한계면 숫자를 그대로 남긴다 (조작 금지).
 */
@EnabledIfEnvironmentVariable(named = "NPC_LOAD", matches = "true")
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "app.npc.enabled=true",
        "app.npc.mode=relay",
        "app.npc.timeout=15s",
        "app.npc.chat-limit=10000",
        "app.npc-voice.url=http://127.0.0.1:9"})
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class NpcLoadTest {

    static final List<String> SAYS = List.of("안녕!", "뭐 해?", "오늘 날씨 어때?", "밥 먹었어?", "심심한데 뭐 할까?", "여기가 어디야?", "너는 뭐 좋아해?",
            "요즘 고민 있어?", "나 오늘 시험 망쳤어", "우리 어떤 사이야?", "이 섬에서 가 볼 만한 곳 알려 줘", "고마워", "졸려 보인다", "다음에 또 봐");
    static final List<String> NPCS = List.of("rangi", "kpop", "flight", "fish", "claw", "mongsil", "guide", "kart");
    static final JsonMapper JSON = JsonMapper.builder().enable(SerializationFeature.INDENT_OUTPUT).build();

    @LocalServerPort
    int port;
    @Autowired
    NpcChatService chat;
    @Autowired
    NpcRelay relay;

    record Turn(long at, String npc, int status, String mode, long ms, String error) {
    }

    record Sample(long at, Integer gpuUtil, Integer vramMb, double cpu, long freeMb, int queue, int seatsUsed, int seatsWaiting, String breaker) {
    }

    Process relayProcess;

    Process startRelay() throws Exception {
        Path root = Path.of("..").toAbsolutePath().normalize();
        ProcessBuilder pb = new ProcessBuilder("python", "npc-relay/relay.py").directory(root.toFile());
        pb.environment().put("NPC_RELAY_SERVER", "http://localhost:" + port);
        pb.environment().put("WORKER_CREDENTIALS", "test-worker:test-worker-secret");
        pb.environment().put("NPC_RELAY_NAME", "load-desk");
        pb.environment().put("NPC_RELAY_SLOTS", System.getenv().getOrDefault("NPC_LOAD_SLOTS", "8"));
        pb.environment().put("NPC_RELAY_CHAT_WORKERS", System.getenv().getOrDefault("NPC_LOAD_CHAT_WORKERS", "2"));
        pb.environment().put("NPC_RELAY_VOICE_WORKERS", "0");
        pb.environment().put("NPC_RELAY_EMBED_WORKERS", "1");
        pb.environment().put("NPC_RELAY_LOCK_PORT", "0"); // 이 PC 의 다른 릴레이와 겹치지 않게
        pb.redirectErrorStream(true).redirectOutput(new File("build/npc-eval/load/relay.log"));
        Process p = pb.start();
        long until = System.nanoTime() + Duration.ofSeconds(60).toNanos();
        while (chat.seatStatus().get("capacity") instanceof Integer c && c == 0 && System.nanoTime() < until) {
            Thread.sleep(300);
        }
        return p;
    }

    void stopRelay(Process p) {
        p.descendants().forEach(ProcessHandle::destroyForcibly);
        p.destroyForcibly();
    }

    @Test
    @DisplayName("동시 1 · 5 · 10 · 20 명 + 릴레이 장애 · 복구: 게임 서버 유지 · 최종 실패 0 · 장애 중 노트 · 복구 뒤 LLM")
    @SuppressWarnings("unchecked")
    void load() throws Exception {
        Files.createDirectories(Path.of("build/npc-eval/load"));
        int seconds = Integer.parseInt(System.getenv().getOrDefault("NPC_LOAD_SECONDS", "60"));
        List<Integer> levels = java.util.Arrays.stream(System.getenv().getOrDefault("NPC_LOAD_LEVELS", "1,5,10,20").split(","))
                .map(String::strip).map(Integer::parseInt).toList();
        relayProcess = startRelay();
        // 모델을 GPU 에 올려 둔다 (첫 대답이 측정에 섞이지 않게)
        ApiClient warm = new ApiClient(port);
        String warmCookie = warm.newSession();
        for (int i = 0; i < 3; i++) {
            warm.send("POST", "/api/v1/npcs/rangi/chat", Map.of("message", "안녕", "history", List.of()), warmCookie);
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("at", java.time.Instant.now().toString());
        result.put("seconds", seconds);
        List<Map<String, Object>> phases = new ArrayList<>();
        try {
            for (int n : levels) {
                phases.add(phase("동시 " + n + "명", n, seconds, null));
            }
            // 장애 · 복구: 5명이 말하는 중 (10초 뒤 릴레이 끔 → 장애 30초 → 다시 켬 → 복구 관찰)
            phases.add(phase("장애 · 복구 (5명)", 5, Math.max(90, seconds + 30), t -> {
                try {
                    Thread.sleep(10_000);
                    stopRelay(relayProcess);
                    t.put("relayDownAt", System.currentTimeMillis());
                    Thread.sleep(30_000);
                    t.put("relayUpAt", System.currentTimeMillis());
                    relayProcess = startRelay();
                } catch (Exception e) {
                    throw new IllegalStateException(e);
                }
            }));
        } finally {
            stopRelay(relayProcess);
        }
        result.put("phases", phases);
        result.put("serverAlive", new ApiClient(port).send("GET", "/api/v1/npcs/plan", null, null).status() == 200);
        result.put("stats", chat.stats().ops(null, null, Duration.ofHours(1)));
        Files.writeString(Path.of("build/npc-eval/load/load.json"), JSON.writeValueAsString(result));
        Files.writeString(Path.of("build/npc-eval/load/load.md"), markdown(result));
        System.out.println("NPC 부하 보고서: " + Path.of("build/npc-eval/load/load.md").toAbsolutePath());

        assertThat(result.get("serverAlive")).as("게임 서버 유지").isEqualTo(true);
        for (Map<String, Object> ph : phases) {
            assertThat(ph.get("finalFail")).as(ph.get("name") + " 최종 실패 (화면이 못 받는 오류)").isEqualTo(0L);
            assertThat(ph.get("lost")).as(ph.get("name") + " 유실 응답").isEqualTo(0L);
        }
        Map<String, Object> fault = phases.getLast();
        assertThat(fault.get("downModes")).as("장애 중엔 노트로").isInstanceOf(Map.class);
        assertThat(((Map<String, Long>) fault.get("downModes")).getOrDefault("llm", 0L)).as("장애 중 LLM 대답 없음").isZero();
        assertThat(fault.get("recoveryMs")).as("복구 뒤 LLM 자동 복귀").isNotNull();
    }

    interface Fault {
        void run(Map<String, Object> times);
    }

    Map<String, Object> phase(String name, int users, int seconds, Fault fault) throws Exception {
        ApiClient api = new ApiClient(port);
        List<String> cookies = new ArrayList<>();
        for (int i = 0; i < users; i++) {
            cookies.add(api.newSession());
        }
        ConcurrentLinkedQueue<Turn> turns = new ConcurrentLinkedQueue<>();
        ConcurrentLinkedQueue<Sample> samples = new ConcurrentLinkedQueue<>();
        AtomicBoolean running = new AtomicBoolean(true);
        Map<String, Object> times = Collections.synchronizedMap(new LinkedHashMap<>());
        long started = System.currentTimeMillis();
        ExecutorService pool = Executors.newFixedThreadPool(users + 2);
        for (int i = 0; i < users; i++) {
            String cookie = cookies.get(i);
            Random rnd = new Random(i * 31L + users);
            String npc = NPCS.get(i % NPCS.size());
            pool.submit(() -> {
                ApiClient c = new ApiClient(port);
                while (running.get()) {
                    long t0 = System.currentTimeMillis();
                    try {
                        Res r = c.send("POST", "/api/v1/npcs/" + npc + "/chat", Map.of("message", SAYS.get(rnd.nextInt(SAYS.size())), "history", List.of()), cookie);
                        Object mode = r.status() == 200 && r.body() != null ? r.body().get("mode") : null;
                        turns.add(new Turn(t0, npc, r.status(), mode == null ? null : "rest".equals(mode) ? "notes" : "llm",
                                System.currentTimeMillis() - t0, r.status() == 200 ? null : r.code()));
                    } catch (RuntimeException e) {
                        turns.add(new Turn(t0, npc, -1, null, System.currentTimeMillis() - t0, "LOST:" + e.getClass().getSimpleName()));
                    }
                    try {
                        Thread.sleep(2000 + rnd.nextInt(3000));
                    } catch (InterruptedException e) {
                        return;
                    }
                }
            });
        }
        pool.submit(() -> {
            com.sun.management.OperatingSystemMXBean os = (com.sun.management.OperatingSystemMXBean) ManagementFactory.getOperatingSystemMXBean();
            while (running.get()) {
                Integer util = null, vram = null;
                try {
                    Process p = new ProcessBuilder("nvidia-smi", "--query-gpu=utilization.gpu,memory.used", "--format=csv,noheader,nounits").start();
                    String[] v = new String(p.getInputStream().readAllBytes()).strip().split(",\\s*");
                    util = Integer.parseInt(v[0].strip());
                    vram = Integer.parseInt(v[1].strip());
                } catch (Exception ignored) {
                    // GPU 정보 없음
                }
                Map<String, Object> seats = chat.seatStatus();
                samples.add(new Sample(System.currentTimeMillis(), util, vram, os.getCpuLoad(), os.getFreeMemorySize() / (1024 * 1024),
                        relay.pendingCount(), ((Number) seats.get("used")).intValue(), ((Number) seats.get("waiting")).intValue(), String.valueOf(seats.get("breaker"))));
                try {
                    Thread.sleep(2000);
                } catch (InterruptedException e) {
                    return;
                }
            }
        });
        if (fault != null) {
            pool.submit(() -> fault.run(times));
        }
        Thread.sleep(seconds * 1000L);
        running.set(false);
        pool.shutdown();
        pool.awaitTermination(60, TimeUnit.SECONDS);
        return summarize(name, users, new ArrayList<>(turns), new ArrayList<>(samples), times, started);
    }

    static Map<String, Object> summarize(String name, int users, List<Turn> turns, List<Sample> samples, Map<String, Object> times, long started) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("name", name);
        m.put("users", users);
        m.put("requests", (long) turns.size());
        long ok = turns.stream().filter(t -> t.status() == 200).count();
        m.put("successRate", turns.isEmpty() ? 0 : Math.round(ok * 1000.0 / turns.size()) / 10.0);
        m.put("finalFail", turns.stream().filter(t -> t.status() != 200 && t.status() != -1
                && !List.of("NPC_UNAVAILABLE", "NPC_DISABLED").contains(t.error())).count());
        m.put("lost", turns.stream().filter(t -> t.status() == -1).count());
        m.put("modes", count(turns));
        m.put("fallbackRate", ok == 0 ? 0 : Math.round(turns.stream().filter(t -> "notes".equals(t.mode())).count() * 1000.0 / ok) / 10.0);
        List<Long> all = turns.stream().filter(t -> t.status() == 200).map(Turn::ms).sorted().toList();
        List<Long> llm = turns.stream().filter(t -> "llm".equals(t.mode())).map(Turn::ms).sorted().toList();
        m.put("firstP50", NpcQualityEval.pct(all, 50));
        m.put("firstP95", NpcQualityEval.pct(all, 95));
        m.put("totalP95", NpcQualityEval.pct(all, 95));
        m.put("llmP50", NpcQualityEval.pct(llm, 50));
        m.put("llmP95", NpcQualityEval.pct(llm, 95));
        m.put("maxMs", all.isEmpty() ? 0 : all.getLast());
        m.put("errors", turns.stream().filter(t -> t.error() != null).collect(java.util.stream.Collectors.groupingBy(Turn::error, java.util.stream.Collectors.counting())));
        m.put("gpuUtilMax", samples.stream().map(Sample::gpuUtil).filter(java.util.Objects::nonNull).max(Integer::compare).orElse(null));
        m.put("vramMaxMb", samples.stream().map(Sample::vramMb).filter(java.util.Objects::nonNull).max(Integer::compare).orElse(null));
        m.put("cpuMax", samples.stream().mapToDouble(Sample::cpu).max().orElse(0));
        m.put("freeRamMinMb", samples.stream().mapToLong(Sample::freeMb).min().orElse(0));
        m.put("queueMax", samples.stream().mapToInt(Sample::queue).max().orElse(0));
        m.put("seatsWaitingMax", samples.stream().mapToInt(Sample::seatsWaiting).max().orElse(0));
        m.put("breakerStates", samples.stream().map(Sample::breaker).distinct().toList());
        if (times.containsKey("relayDownAt")) {
            long down = (long) times.get("relayDownAt"), up = (long) times.get("relayUpAt");
            List<Turn> during = turns.stream().filter(t -> t.at() >= down + 1000 && t.at() < up).toList();
            m.put("downTurns", (long) during.size());
            m.put("downModes", count(during));
            m.put("downP95", NpcQualityEval.pct(during.stream().filter(t -> t.status() == 200).map(Turn::ms).sorted().toList(), 95));
            m.put("recoveryMs", turns.stream().filter(t -> t.at() >= up && "llm".equals(t.mode())).mapToLong(t -> t.at() + t.ms() - up).min().stream()
                    .boxed().findFirst().orElse(null));
        }
        return m;
    }

    static Map<String, Long> count(List<Turn> turns) {
        Map<String, Long> out = new LinkedHashMap<>();
        turns.forEach(t -> out.merge(t.mode() == null ? "error" : t.mode(), 1L, Long::sum));
        return out;
    }

    @SuppressWarnings("unchecked")
    static String markdown(Map<String, Object> r) {
        StringBuilder b = new StringBuilder("# NPC 동시 대화 부하 · 장애 복구\n\n- 실행: ").append(r.get("at")).append(" · 단계마다 ").append(r.get("seconds"))
                .append("초 · 백엔드(relay 모드) ← npc-relay/relay.py ← 로컬 Ollama\n- 첫 답변 = 전체 응답 (스트리밍 없음) · 생각 시간 2~5초\n\n");
        List<String> cols = List.of("users", "requests", "successRate", "finalFail", "lost", "modes", "fallbackRate", "firstP50", "firstP95", "totalP95",
                "llmP50", "llmP95", "maxMs", "queueMax", "seatsWaitingMax", "gpuUtilMax", "vramMaxMb", "cpuMax", "freeRamMinMb", "breakerStates", "errors");
        b.append("| 단계 | ").append(String.join(" | ", cols)).append(" |\n|---|").append("---|".repeat(cols.size())).append("\n");
        for (Map<String, Object> ph : (List<Map<String, Object>>) r.get("phases")) {
            b.append("| ").append(ph.get("name"));
            cols.forEach(c -> b.append(" | ").append(ph.get(c) instanceof Double d ? Math.round(d * 100) / 100.0 : ph.get(c)));
            b.append(" |\n");
        }
        Map<String, Object> fault = ((List<Map<String, Object>>) r.get("phases")).getLast();
        b.append("\n## 장애 · 복구\n\n- 릴레이를 끈 30초 동안 말 ").append(fault.get("downTurns")).append("번: ").append(fault.get("downModes"))
                .append(" · p95 ").append(fault.get("downP95")).append("ms\n- 다시 켠 뒤 첫 LLM 대답까지 ").append(fault.get("recoveryMs")).append("ms\n- 게임 서버 유지: ")
                .append(r.get("serverAlive")).append("\n");
        return b.toString();
    }
}
