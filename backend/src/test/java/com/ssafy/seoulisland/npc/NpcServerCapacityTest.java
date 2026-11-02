package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import java.lang.management.ManagementFactory;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.stream.Collectors;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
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
 * 서버 한계 (설계 ai-npc-world 9장 T1, NPC_CAPACITY=true): <b>AI 서버(릴레이 · Ollama) 없이</b> 동시 대화를 몇 명까지 받나.
 * relay 모드인데 붙은 릴레이가 없으니 자리 0 → 모든 대화가 바쁨(쉬는 모드 · 노트 대답)이다. 이때 백엔드 자체가 버티는 한계를 잰다.
 * 실제 한계 = min(이 숫자, GPU 자리) — GPU 쪽은 {@code docs/ops/npc-capacity-desk.md}.
 *
 * <p>가짜 플레이어 N 명(각자 다른 계정)이 주민 여럿에게 {@code NPC_CAP_THINK_MS}(기본 4~8초)마다 말을 건다.
 * 결과: {@code backend/build/npc-eval/capacity/capacity.{json,md}}. 숫자는 그대로 남긴다 (조작 금지).
 * <pre>NPC_CAPACITY=true NPC_CAP_LEVELS=10,50,100,200,400 NPC_CAP_SECONDS=40 ./gradlew test --tests '*NpcServerCapacityTest'</pre>
 */
@EnabledIfEnvironmentVariable(named = "NPC_CAPACITY", matches = "true")
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "app.npc.enabled=true",
        "app.npc.mode=relay",
        "app.npc.timeout=15s",
        "app.npc.chat-limit=10000",
        "app.npc-voice.url=http://127.0.0.1:9"})
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class NpcServerCapacityTest {

    static final List<String> SAYS = List.of("안녕!", "뭐 해?", "오늘 날씨 어때?", "밥 먹었어?", "심심한데 뭐 할까?", "너는 뭐 좋아해?",
            "나 내일 시험 있어", "우리 어떤 사이야?", "가 볼 만한 곳 알려 줘", "고마워", "다음에 또 봐", "요즘 뭐가 재밌어?");
    static final JsonMapper JSON = JsonMapper.builder().enable(SerializationFeature.INDENT_OUTPUT).build();

    @LocalServerPort
    int port;
    @Autowired
    NpcChatService chat;

    record Turn(long at, String npc, int nth, int status, String mode, long ms, String error) {
    }

    @Test
    @Timeout(value = 18, unit = TimeUnit.MINUTES) // 기본 2분(build.gradle)으로는 단계 여럿을 못 잰다 · Gradle 작업 상한 20분 안
    @DisplayName("AI 서버 없이: 동시 대화 N 명 — 모두 바쁨(노트)으로 대답 · 실패 · 유실 0 이 어디까지 지켜지나")
    void capacity() throws Exception {
        Path out = Path.of("build/npc-eval/capacity");
        Files.createDirectories(out);
        int seconds = Integer.parseInt(System.getenv().getOrDefault("NPC_CAP_SECONDS", "40"));
        int[] think = Arrays.stream(System.getenv().getOrDefault("NPC_CAP_THINK_MS", "4000,8000").split(",")).mapToInt(s -> Integer.parseInt(s.strip())).toArray();
        List<Integer> levels = Arrays.stream(System.getenv().getOrDefault("NPC_CAP_LEVELS", "10,50,100,200,400").split(","))
                .map(String::strip).map(Integer::parseInt).toList();
        assertThat(chat.seatStatus().get("capacity")).as("릴레이가 없으니 AI 자리 0").isEqualTo(0);

        List<String> npcs = List.copyOf(NpcNotes.NPCS);
        List<String> cookies = new ArrayList<>();
        ApiClient api = new ApiClient(port);
        List<Map<String, Object>> phases = new ArrayList<>();
        for (int n : levels) {
            while (cookies.size() < n) {
                cookies.add(api.newSession());
            }
            phases.add(phase(n, seconds, think, npcs, cookies.subList(0, n)));
            System.out.println("NPC 서버 한계: " + phases.getLast());
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("at", java.time.Instant.now().toString());
        result.put("seconds", seconds);
        result.put("thinkMs", think);
        result.put("cpus", Runtime.getRuntime().availableProcessors());
        result.put("maxHeapMb", Runtime.getRuntime().maxMemory() / (1024 * 1024));
        result.put("phases", phases);
        result.put("serverAlive", api.send("GET", "/api/v1/npcs/plan", null, null).status() == 200);
        Files.writeString(out.resolve("capacity.json"), JSON.writeValueAsString(result));
        Files.writeString(out.resolve("capacity.md"), markdown(result));
        System.out.println("NPC 서버 한계 보고서: " + out.resolve("capacity.md").toAbsolutePath());

        assertThat(result.get("serverAlive")).as("게임 서버 유지").isEqualTo(true);
        // 가장 작은 단계는 반드시 깨끗해야 한다 (그 위는 숫자를 그대로 남기고 보고서에서 판단)
        assertThat(phases.getFirst().get("fail")).as("가장 작은 단계 실패").isEqualTo(0L);
        assertThat(phases.getFirst().get("lost")).as("가장 작은 단계 유실").isEqualTo(0L);
    }

    Map<String, Object> phase(int users, int seconds, int[] think, List<String> npcs, List<String> cookies) throws Exception {
        ConcurrentLinkedQueue<Turn> turns = new ConcurrentLinkedQueue<>();
        ConcurrentLinkedQueue<Double> cpu = new ConcurrentLinkedQueue<>();
        AtomicBoolean running = new AtomicBoolean(true);
        ExecutorService pool = Executors.newFixedThreadPool(users + 1);
        long started = System.currentTimeMillis();
        for (int i = 0; i < users; i++) {
            String cookie = cookies.get(i);
            Random rnd = new Random(i * 31L + users);
            String npc = npcs.get(i % npcs.size());
            pool.submit(() -> {
                ApiClient c = new ApiClient(port);
                try {
                    Thread.sleep(rnd.nextInt(think[1])); // 한꺼번에 몰리지 않게 시작을 흩는다
                } catch (InterruptedException e) {
                    return;
                }
                int nth = 0;
                while (running.get()) {
                    long t0 = System.currentTimeMillis();
                    nth++;
                    try {
                        Res r = c.send("POST", "/api/v1/npcs/" + npc + "/chat", Map.of("message", SAYS.get(rnd.nextInt(SAYS.size())), "history", List.of()), cookie);
                        Object mode = r.status() == 200 && r.body() != null ? r.body().get("mode") : null;
                        turns.add(new Turn(t0, npc, nth, r.status(), mode == null ? null : String.valueOf(mode), System.currentTimeMillis() - t0, r.status() == 200 ? null : r.code()));
                    } catch (RuntimeException e) {
                        turns.add(new Turn(t0, npc, nth, -1, null, System.currentTimeMillis() - t0, "LOST:" + e.getClass().getSimpleName()));
                    }
                    try {
                        Thread.sleep(think[0] + rnd.nextInt(Math.max(1, think[1] - think[0])));
                    } catch (InterruptedException e) {
                        return;
                    }
                }
            });
        }
        pool.submit(() -> {
            com.sun.management.OperatingSystemMXBean os = (com.sun.management.OperatingSystemMXBean) ManagementFactory.getOperatingSystemMXBean();
            while (running.get()) {
                cpu.add(os.getCpuLoad());
                try {
                    Thread.sleep(1000);
                } catch (InterruptedException e) {
                    return;
                }
            }
        });
        Thread.sleep(seconds * 1000L);
        running.set(false);
        pool.shutdown(); // 하던 요청은 끝까지 받는다 (끊으면 유실로 잘못 센다)
        if (!pool.awaitTermination(60, TimeUnit.SECONDS)) {
            pool.shutdownNow();
        }
        List<Turn> all = new ArrayList<>(turns);
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("users", users);
        m.put("requests", (long) all.size());
        m.put("perSecond", Math.round(all.size() * 10.0 / Math.max(1, (System.currentTimeMillis() - started) / 1000.0)) / 10.0);
        long ok = all.stream().filter(t -> t.status() == 200).count();
        m.put("ok", ok);
        m.put("fail", all.stream().filter(t -> t.status() != 200 && t.status() != -1).count());
        m.put("lost", all.stream().filter(t -> t.status() == -1).count());
        m.put("modes", all.stream().filter(t -> t.mode() != null).collect(Collectors.groupingBy(Turn::mode, Collectors.counting())));
        List<Long> ms = all.stream().filter(t -> t.status() == 200).map(Turn::ms).sorted().toList();
        m.put("p50", NpcQualityEval.pct(ms, 50));
        m.put("p95", NpcQualityEval.pct(ms, 95));
        m.put("p99", NpcQualityEval.pct(ms, 99));
        m.put("maxMs", ms.isEmpty() ? 0 : ms.getLast());
        m.put("errors", all.stream().filter(t -> t.error() != null).collect(Collectors.groupingBy(Turn::error, Collectors.counting())));
        // 느린 대답 (2초 넘음): 몇 번째 말인지 · 어느 주민인지 · 단계 시작 뒤 몇 초인지 — 막힘 원인 찾기
        List<Turn> slow = all.stream().filter(t -> t.status() == 200 && t.ms() > 2000).toList();
        m.put("slow", slow.size());
        m.put("slowByNth", slow.stream().collect(Collectors.groupingBy(t -> Math.min(t.nth(), 3), java.util.TreeMap::new, Collectors.counting())));
        m.put("slowByNpc", slow.stream().collect(Collectors.groupingBy(Turn::npc, java.util.TreeMap::new, Collectors.counting())));
        m.put("slowBySec", slow.stream().collect(Collectors.groupingBy(t -> (t.at() - started) / 5000 * 5, java.util.TreeMap::new, Collectors.counting())));
        m.put("cpuMax", Math.round(cpu.stream().mapToDouble(Double::doubleValue).max().orElse(0) * 100));
        return m;
    }

    @SuppressWarnings("unchecked")
    static String markdown(Map<String, Object> r) {
        StringBuilder sb = new StringBuilder();
        sb.append("# NPC 서버 한계 — AI 서버 없이 (설계 ai-npc-world 9장 T1)\n\n");
        sb.append("- 측정: ").append(r.get("at")).append(" · 단계마다 ").append(r.get("seconds")).append("초 · 말 사이 ")
                .append(Arrays.toString((int[]) r.get("thinkMs"))).append("ms · CPU ").append(r.get("cpus")).append("개 · 힙 최대 ")
                .append(r.get("maxHeapMb")).append("MB\n");
        sb.append("- 조건: relay 모드 · 릴레이 없음 → AI 자리 0 → 모든 대답이 바쁨(노트). 백엔드 + 테스트용 PostgreSQL 이 한 PC 에서 같이 돎\n\n");
        sb.append("| 동시 | 말 수 | 초당 | 성공 | 실패 | 유실 | 중간 | 느린 5% | 느린 1% | 최대 | CPU 최대 | 오류 |\n");
        sb.append("|---|---|---|---|---|---|---|---|---|---|---|---|\n");
        for (Map<String, Object> p : (List<Map<String, Object>>) r.get("phases")) {
            sb.append("| ").append(p.get("users")).append(" | ").append(p.get("requests")).append(" | ").append(p.get("perSecond"))
                    .append(" | ").append(p.get("ok")).append(" | ").append(p.get("fail")).append(" | ").append(p.get("lost"))
                    .append(" | ").append(p.get("p50")).append("ms | ").append(p.get("p95")).append("ms | ").append(p.get("p99"))
                    .append("ms | ").append(p.get("maxMs")).append("ms | ").append(p.get("cpuMax")).append("% | ").append(p.get("errors")).append(" |\n");
        }
        return sb.toString();
    }
}
