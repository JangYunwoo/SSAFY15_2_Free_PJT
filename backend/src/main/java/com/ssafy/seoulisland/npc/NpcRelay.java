package com.ssafy.seoulisland.npc;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

/**
 * relay 모드 LLM: GPU 가 없는 서버(EC2)가 NPC 질문을 줄에 세워 두면, GPU 가 있는 PC 의 릴레이
 * ({@code npc-relay/relay.py})가 {@code /internal/v1/npc-llm/claim} 으로 가져가 로컬 Ollama 로 답하고 돌려준다.
 * 3D 차량 생성 worker 와 같은 방식이라 PC 의 Ollama 를 인터넷에 열지 않는다.
 *
 * <p>작업은 세 가지: {@code chat}(NPC 대답, Ollama) · {@code stt}(녹음 → 글) · {@code tts}(대사 → 목소리, npc-voice).
 * 목소리도 GPU PC 의 npc-voice 가 만들어서 EC2 에서도 말로 대화할 수 있다.
 *
 * <p>릴레이가 {@link #ONLINE} 동안 한 번도 안 왔으면 기다리지 않고 바로 실패 → NPC 는 고정 대사로 대답한다.
 * 줄과 작업은 서버 메모리에 있다 (백엔드 한 대 전제, 다시 켜면 비어 있음).
 */
@Component
@ConditionalOnProperty(name = "app.npc.mode", havingValue = "relay")
class NpcRelay implements NpcLlm {

    private static final Logger log = LoggerFactory.getLogger(NpcRelay.class);

    /** 릴레이가 이 안에 claim 하러 왔으면 연결된 것으로 본다 (릴레이는 길게 기다렸다 바로 다시 온다) */
    static final Duration ONLINE = Duration.ofSeconds(30);
    /** 한꺼번에 기다릴 수 있는 질문 수 (GPU 하나가 차례로 답한다) */
    static final int QUEUE_MAX = 32;

    /** 릴레이에게 넘길 작업. kind 에 따라 릴레이가 Ollama 또는 npc-voice 를 부르고 결과를 돌려준다 */
    record Job(String id, String kind, Map<String, Object> body, CompletableFuture<Map<String, Object>> result, Instant at) {
    }

    private final NpcProperties props;
    private final Clock clock;
    private final BlockingQueue<Job> queue = new LinkedBlockingQueue<>(QUEUE_MAX);
    private final Map<String, Job> open = new ConcurrentHashMap<>();
    private volatile Instant lastSeen = Instant.EPOCH;
    private volatile boolean announced = false;

    @Autowired
    NpcRelay(NpcProperties props) {
        this(props, Clock.systemUTC());
    }

    NpcRelay(NpcProperties props, Clock clock) {
        this.props = props;
        this.clock = clock;
    }

    boolean online() {
        return lastSeen.isAfter(clock.instant().minus(ONLINE));
    }

    @Override
    public String complete(List<Message> messages) {
        Object content = submit("chat", Map.of("messages", List.copyOf(messages)), props.timeout()).get("content");
        return content instanceof String s ? s : "";
    }

    /** 목소리 작업 (stt: { audio(base64), contentType } → { text } · tts: { text, speed, pitch } → { audio(base64) } | { unavailable }) */
    Map<String, Object> voice(String kind, Map<String, Object> body, Duration timeout) {
        return submit(kind, body, timeout);
    }

    private Map<String, Object> submit(String kind, Map<String, Object> body, Duration timeout) {
        if (!online()) {
            throw new NpcLlmException("NPC 릴레이 PC 가 연결돼 있지 않음", null);
        }
        Job job = new Job(UUID.randomUUID().toString(), kind, body, new CompletableFuture<>(), clock.instant());
        open.put(job.id(), job);
        try {
            if (!queue.offer(job)) {
                throw new NpcLlmException("NPC 릴레이 줄이 꽉 참", null);
            }
            return job.result().get(timeout.toMillis(), TimeUnit.MILLISECONDS);
        } catch (TimeoutException e) {
            throw new NpcLlmException("NPC 릴레이 대답 시간 초과", e);
        } catch (ExecutionException e) {
            throw new NpcLlmException("NPC 릴레이 실패: " + e.getCause().getMessage(), e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new NpcLlmException("NPC 릴레이 기다리다 중단됨", e);
        } finally {
            open.remove(job.id());
            queue.remove(job);
        }
    }

    /** 릴레이가 작업을 가져간다. wait 동안 기다렸다가 없으면 빈 값 (오래된 · 이미 끝난 작업은 건너뜀) */
    Optional<Job> claim(Duration wait) throws InterruptedException {
        touch();
        long deadline = System.nanoTime() + wait.toNanos();
        while (true) {
            long left = deadline - System.nanoTime();
            Job job = queue.poll(Math.max(0, left), TimeUnit.NANOSECONDS);
            touch();
            if (job == null) {
                return Optional.empty();
            }
            if (open.containsKey(job.id()) && !job.result().isDone()) {
                return Optional.of(job);
            }
        }
    }

    boolean finish(String id, String content) {
        return finish(id, Map.of("content", content == null ? "" : content));
    }

    boolean finish(String id, Map<String, Object> result) {
        Job job = open.get(id);
        return job != null && job.result().complete(result == null ? Map.of() : result);
    }

    boolean fail(String id, String reason) {
        Job job = open.get(id);
        return job != null && job.result().completeExceptionally(new IllegalStateException(reason == null ? "릴레이 실패" : reason));
    }

    /** 릴레이에게 보낼 작업 내용. chat 은 Ollama /api/chat 본문에 그대로 쓴다 */
    Map<String, Object> payload(Job job) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("jobId", job.id());
        m.put("kind", job.kind());
        if ("chat".equals(job.kind())) {
            m.put("model", props.model());
            m.put("keepAlive", props.keepAlive());
            m.put("format", OllamaNpcLlm.FORMAT);
            m.put("options", OllamaNpcLlm.OPTIONS);
        }
        m.putAll(job.body());
        return m;
    }

    private void touch() {
        boolean was = online();
        lastSeen = clock.instant();
        if (!was || !announced) {
            announced = true;
            log.info("NPC 릴레이 연결됨: 이제 NPC 대답을 GPU PC 가 만든다 (model={})", props.model());
        }
    }
}
