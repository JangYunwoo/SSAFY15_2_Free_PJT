package com.ssafy.seoulisland.npc;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Collection;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.locks.Condition;
import java.util.concurrent.locks.ReentrantLock;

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
 * <p>작업 종류는 {@code chat}(NPC 대답), {@code stt}(녹음 → 글), {@code tts}(기존 음성), {@code tts-omnivoice}(지원 주민 음성)다.
 * 목소리도 GPU PC 의 npc-voice 가 만들어서 EC2 에서도 말로 대화할 수 있다.
 *
 * <p>릴레이(PC)는 여러 대 붙을 수 있다. 같은 줄에서 먼저 손을 내민 PC 가 가져가므로 한 대가 바쁘거나 꺼져도 다른 PC 가 받는다.
 * <ul>
 *   <li>PC 는 claim 때 자기가 할 수 있는 작업 종류({@code kinds})만 받는다 (npc-voice 없는 PC 는 chat 만).</li>
 *   <li>보조 PC 는 {@code minAgeMs} 를 줘서 그만큼 기다린 작업만 가져간다 → 빠른 PC 가 놀고 있으면 그쪽이 먼저 받는다.</li>
 *   <li>PC 가 실패를 알리면, 그 종류를 하는 다른 PC 가 붙어 있을 때 한 번 더 줄에 세운다 (같은 PC 에는 다시 안 줌).</li>
 * </ul>
 *
 * <p>그 종류를 하는 릴레이가 {@link #ONLINE} 동안 한 번도 안 왔으면 기다리지 않고 바로 실패 → NPC 는 고정 대사,
 * 목소리는 브라우저 목소리로 대신한다. 줄과 작업은 서버 메모리에 있다 (백엔드 한 대 전제, 다시 켜면 비어 있음).
 */
@Component
@org.springframework.boot.autoconfigure.condition.ConditionalOnExpression("'${app.npc.mode:direct}' == 'relay' || ${app.agents.conversation.relay-enabled:false} || ${app.vehicle-seat.chat-enabled:false}")
class NpcRelay implements NpcLlm {

    private static final Logger log = LoggerFactory.getLogger(NpcRelay.class);

    /** 릴레이가 이 안에 claim 하러 왔으면 연결된 것으로 본다 (릴레이는 길게 기다렸다 바로 다시 온다) */
    static final Duration ONLINE = Duration.ofSeconds(30);
    /** 한꺼번에 기다릴 수 있는 질문 수 */
    static final int QUEUE_MAX = 32;
    /**
     * 상태를 안 보내는 예전 릴레이의 자리 수. 데스크탑 RTX 4060 부하 테스트(docs/ops/npc-capacity-desk.md): 글 대답은 10명까지
     * 빠른 대답은 동시 3~4명이고 5명부터 느린 5%가 5초를 넘음 → 데스크탑도 NPC_RELAY_SLOTS=4
     */
    static final int DEFAULT_SLOTS = 4;
    /** 서버 목소리 자리 (CPU MeloTTS 는 한 문장씩이라 3명부터 첫 목소리가 4초를 넘었다 → 2) */
    static final int DEFAULT_VOICE_SLOTS = 2;
    /** 최근 대답이 이보다 느리면 그 PC 는 새 자리를 안 받는다 */
    static final int SLOW_CHAT_MS = 4000;
    /** 최근 목소리가 이보다 느리면 새 대화는 브라우저 목소리로 */
    static final int SLOW_VOICE_MS = 3000;
    /** GPU 남은 메모리가 이보다 적으면 그 PC 는 자리 0 */
    static final int MIN_FREE_VRAM_MB = 500;

    /**
     * 릴레이가 claim 때 함께 보내는 PC 상태. slots 그 PC 가 감당하는 동시 대화 수 · chatMs/voiceMs 최근 평균 처리 시간 ·
     * oom 최근 1분 안에 GPU 메모리 부족이 났나 · model 그 PC 가 실제로 부르는 Ollama 모델 (릴레이 NPC_RELAY_MODEL, 설계 server-scale C-4)
     */
    record Health(String gpu, Integer vramTotalMb, Integer vramUsedMb, Integer slots, Integer voiceSlots, Integer chatMs, Integer voiceMs,
            Boolean oom, String model) {
        /** model 을 안 보내는 예전 릴레이 */
        Health(String gpu, Integer vramTotalMb, Integer vramUsedMb, Integer slots, Integer voiceSlots, Integer chatMs, Integer voiceMs,
                Boolean oom) {
            this(gpu, vramTotalMb, vramUsedMb, slots, voiceSlots, chatMs, voiceMs, oom, null);
        }

        /** 새 자리를 받아도 되나 */
        boolean healthy() {
            boolean vramOk = vramTotalMb == null || vramUsedMb == null || vramTotalMb - vramUsedMb >= MIN_FREE_VRAM_MB;
            return !Boolean.TRUE.equals(oom) && vramOk && (chatMs == null || chatMs <= SLOW_CHAT_MS);
        }

        int seats() {
            return slots == null || slots < 0 ? DEFAULT_SLOTS : slots;
        }

        int voiceSeats() {
            return voiceSlots == null || voiceSlots < 0 ? DEFAULT_VOICE_SLOTS : voiceSlots;
        }
    }

    /** PC 이름 → 마지막으로 받은 상태 · 받은 때 */
    private final Map<String, Health> health = new ConcurrentHashMap<>();

    /** 말 벡터는 대답보다 먼저 만드므로 짧게 기다린다 (넘으면 모범 대답 없이 대답) */
    static final Duration EMBED_TIMEOUT = Duration.ofSeconds(3);
    /** 실패한 작업을 다른 PC 에 다시 맡기는 횟수 */
    static final int RETRY_MAX = 1;
    static final String OMNIVOICE_KIND = "tts-omnivoice";
    static final Set<String> ALL_KINDS = Set.of("chat", "stt", "tts", OMNIVOICE_KIND);
    private static final Set<String> LEGACY_KINDS = Set.of("chat", "stt", "tts");
    private static final Set<String> TTS_KINDS = Set.of("tts", OMNIVOICE_KIND);
    /** X-Relay-Id 를 안 보내는 예전 릴레이 */
    static final String ANONYMOUS = "anonymous";

    /** 릴레이에게 넘길 작업. kind 에 따라 릴레이가 Ollama 또는 npc-voice 를 부르고 결과를 돌려준다. failedBy: 실패한 PC */
    record Job(String id, String kind, Map<String, Object> body, CompletableFuture<Map<String, Object>> result, Instant at,
            Set<String> failedBy, boolean low) {
        Job(String id, String kind, Map<String, Object> body, CompletableFuture<Map<String, Object>> result, Instant at, Set<String> failedBy) {
            this(id, kind, body, result, at, failedBy, false);
        }
    }

    /** 한가할 때 하는 생각 (S7): 이만큼만 기다린다 · 줄에 이보다 많으면 안 넣는다 */
    static final Duration THINK_TIMEOUT = Duration.ofSeconds(12);
    static final int THINK_MAX = 2;


    private final NpcProperties props;
    private final Clock clock;
    private final ReentrantLock lock = new ReentrantLock();
    private final Condition arrived = lock.newCondition();
    private final Deque<Job> pending = new ArrayDeque<>();
    private final Map<String, Job> open = new ConcurrentHashMap<>();
    /**
     * PC 이름 → 작업 종류 → 그 종류로 마지막에 claim 하러 온 때. PC 하나가 종류별 줄(대답 · 목소리 · 말 벡터)을 따로 돌리므로
     * 종류마다 따로 센다 (예전엔 PC 마다 하나만 기억해서 마지막에 온 줄의 종류만 붙어 있는 것으로 보였다 → 목소리 503 이 가끔 남)
     */
    private final Map<String, Map<String, Instant>> relays = new ConcurrentHashMap<>();
    private record SeatModel(String model, Instant at) {}
    private final Map<String, SeatModel> seatModels = new ConcurrentHashMap<>();

    synchronized void seatReadiness(String id, String model, boolean ready) {
        if (id == null || !id.matches("[A-Za-z0-9._-]{1,80}") || model == null
                || !model.matches("[A-Za-z0-9._:/-]{1,100}")) {
            throw com.ssafy.seoulisland.global.error.ApiV1Exception.of(
                    com.ssafy.seoulisland.global.error.ErrorCode.INVALID_REQUEST, "지원하는 seat relay 준비 정보가 아닙니다.");
        }
        seatModels.entrySet().removeIf(e -> !e.getValue().at().isAfter(clock.instant().minus(ONLINE)));
        if (!ready) { seatModels.remove(id); return; }
        if (seatModels.size() >= 64 && !seatModels.containsKey(id)) {
            throw com.ssafy.seoulisland.global.error.ApiV1Exception.of(
                    com.ssafy.seoulisland.global.error.ErrorCode.INVALID_REQUEST, "seat relay 준비 정보가 가득 찼습니다.");
        }
        seatModels.put(id, new SeatModel(model, clock.instant()));
    }

    private boolean seatModelReady(String id, String model) {
        SeatModel state = seatModels.get(id);
        return state != null && state.model().equals(model)
                && state.at().isAfter(clock.instant().minus(ONLINE));
    }

    @Autowired
    NpcRelay(NpcProperties props) {
        this(props, Clock.systemUTC());
    }

    NpcRelay(NpcProperties props, Clock clock) {
        this.props = props;
        this.clock = clock;
    }

    /** 붙어 있는 대답(chat) PC 들 중 건강한 PC 의 자리 합. 하나도 없으면 0 (그동안 NPC 는 미리 쓴 대사로 쉰다) */
    @Override
    public int capacity() {
        Instant since = clock.instant().minus(ONLINE);
        int total = 0;
        for (var e : relays.entrySet()) {
            if (!e.getValue().getOrDefault("chat", Instant.EPOCH).isAfter(since)) {
                continue;
            }
            Health h = health.get(e.getKey());
            total += h == null ? DEFAULT_SLOTS : h.healthy() ? h.seats() : 0;
        }
        return total;
    }

    /** 붙어 있는 목소리(tts) PC 들의 목소리 자리 합 */
    @Override
    public int voiceCapacity() {
        return voiceCapacity(TTS_KINDS);
    }

    @Override
    public int voiceCapacity(String kind) {
        return voiceCapacity(Set.of(kind));
    }

    private int voiceCapacity(Set<String> kinds) {
        Instant since = clock.instant().minus(ONLINE);
        int total = 0;
        for (var e : relays.entrySet()) {
            if (kinds.stream().anyMatch(kind -> e.getValue().getOrDefault(kind, Instant.EPOCH).isAfter(since))) {
                Health h = health.get(e.getKey());
                total += h == null ? DEFAULT_VOICE_SLOTS : h.voiceSeats();
            }
        }
        return total;
    }

    /** 목소리 PC 가 모두 느리거나 없나 */
    @Override
    public boolean voiceSlow() {
        return voiceSlow(TTS_KINDS);
    }

    @Override
    public boolean voiceSlow(String kind) {
        return voiceSlow(Set.of(kind));
    }

    private boolean voiceSlow(Set<String> kinds) {
        Instant since = clock.instant().minus(ONLINE);
        return relays.entrySet().stream()
                .filter(e -> kinds.stream().anyMatch(kind -> e.getValue().getOrDefault(kind, Instant.EPOCH).isAfter(since)))
                .map(e -> health.get(e.getKey()))
                .noneMatch(h -> h == null || h.voiceMs() == null || h.voiceMs() <= SLOW_VOICE_MS);
    }

    /** 관리자 화면: 붙어 있는 PC 마다 GPU · 메모리 · 자리 · 최근 처리 시간 · 건강 */
    /** 기다리는 작업 수 (6단계 운영 화면 줄 깊이) */
    int pendingCount() {
        lock.lock();
        try {
            return pending.size();
        } finally {
            lock.unlock();
        }
    }

    List<Map<String, Object>> relayList() {
        Instant since = clock.instant().minus(ONLINE);
        List<Map<String, Object>> out = new java.util.ArrayList<>();
        relays.forEach((id, kinds) -> {
            List<String> online = kinds.entrySet().stream().filter(k -> k.getValue().isAfter(since)).map(Map.Entry::getKey).sorted().toList();
            if (online.isEmpty()) {
                return;
            }
            Health h = health.get(id);
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("name", id);
            m.put("kinds", online);
            m.put("gpu", h == null ? null : h.gpu());
            m.put("vramUsedMb", h == null ? null : h.vramUsedMb());
            m.put("vramTotalMb", h == null ? null : h.vramTotalMb());
            m.put("model", h == null || h.model() == null || h.model().isBlank() ? null : h.model());
            m.put("slots", online.contains("chat") ? (h == null ? DEFAULT_SLOTS : h.healthy() ? h.seats() : 0) : 0);
            m.put("voiceSlots", online.stream().anyMatch(TTS_KINDS::contains) ? (h == null ? DEFAULT_VOICE_SLOTS : h.voiceSeats()) : 0);
            m.put("chatMs", h == null ? null : h.chatMs());
            m.put("voiceMs", h == null ? null : h.voiceMs());
            m.put("healthy", h == null || h.healthy());
            out.add(m);
        });
        return out;
    }

    /** 아무 릴레이나 붙어 있나 */
    boolean online() {
        return ALL_KINDS.stream().anyMatch(kind -> online(kind, null));
    }

    /** 이 종류를 하는 릴레이가 (except 말고) 붙어 있나 */
    private boolean online(String kind, String except) {
        Instant since = clock.instant().minus(ONLINE);
        return relays.entrySet().stream().anyMatch(e -> !e.getKey().equals(except)
                && e.getValue().getOrDefault(kind, Instant.EPOCH).isAfter(since));
    }

    @Override
    public String complete(List<Message> messages) {
        Object content = submit("chat", Map.of("messages", List.copyOf(messages)), props.timeout()).get("content");
        return content instanceof String s ? s : "";
    }

    /** 한가할 때 하는 생각 (설계 ai-npc-world 8-3): 낮은 줄 — 플레이어 대화가 줄에 있으면 릴레이가 그걸 먼저 가져간다 */
    @Override
    public String think(List<Message> messages) {
        lock.lock();
        try {
            if (pending.stream().filter(Job::low).count() >= THINK_MAX) {
                throw new NpcLlmException("생각 줄이 꽉 참", null);
            }
        } finally {
            lock.unlock();
        }
        Object content = submit("chat", Map.of("messages", List.copyOf(messages)), THINK_TIMEOUT, true).get("content");
        return content instanceof String s ? s : "";
    }

    /**
     * AI 시민 Planner 전용 작업 종류 (docs/agents/ai-citizen-local-qwen-connection.md A안). NPC 작업(chat · stt · tts · embed)과 섞이지 않는다:
     * 판단 전용 relay.py(NPC_RELAY_PLAN_ONLY)만 kinds=[plan] 으로 가져가고, NPC 릴레이 · 예전 릴레이는 plan 을 달라고 하지 않는다.
     * plan 만 하는 PC 는 NPC 대화 자리({@link #capacity()}) · NPC 릴레이 연결({@link #online()} · ALL_KINDS)로 세지 않는다.
     */
    static final String PLAN_KIND = "plan";

    /** 릴레이 PC 가 Planner 작업을 알아보는 표시 (relay.py planner(), 예전 판 호환) */
    static final String PLAN_PURPOSE = "ai_citizen_planner";

    /** Planner 작업이 덮어쓸 수 있는 칸 (그 밖의 칸은 버린다) */
    static final Set<String> PLAN_KEYS = Set.of("model", "modelFamily", "keepAlive", "format", "options");

    /** Planner 줄에 동시에 기다릴 수 있는 작업 수 (넘으면 바로 거절 — 판단 요청이 쌓이지 않게) */
    static final int PLAN_MAX = 2;

    /**
     * AI 시민 Planner: plan 작업으로 넣는다. plan 을 받는 PC 가 없으면 기다리지 않고 바로 실패.
     * job 의 모델 · 형식 · 옵션이 기본값을 덮는다 ({@link #payload}). 메시지 · 대답은 로그에 남기지 않는다.
     */
    @Override
    public String plan(List<Message> messages, Map<String, Object> job, Duration timeout) {
        return planRequest(messages, job, timeout, PLAN_PURPOSE);
    }

    /** Same bounded plan transport; a separate audit purpose, never a Planner prompt. */
    public String converse(List<Message> messages, Map<String, Object> job, Duration timeout) {
        return planRequest(messages, job, timeout, "agent_conversation_v1");
    }

    public String seat(List<Message> messages, Map<String, Object> job, Duration timeout) {
        return structuredRequest(messages, job, timeout, "vehicle_seat_v1", "seat");
    }

    public boolean seatReady(String model) {
        Instant since = clock.instant().minus(ONLINE);
        return relays.entrySet().stream().anyMatch(e -> seatModelReady(e.getKey(), model)
                && e.getValue().getOrDefault("seat", Instant.EPOCH).isAfter(since));
    }

    private String planRequest(List<Message> messages, Map<String, Object> job, Duration timeout, String purpose) {
        return structuredRequest(messages, job, timeout, purpose, PLAN_KIND);
    }

    private String structuredRequest(List<Message> messages, Map<String, Object> job, Duration timeout, String purpose, String kind) {
        if ("seat".equals(kind) ? !seatReady(job == null ? null : (String) job.get("model")) : !online(kind, null)) {
            throw new NpcLlmException("판단 전용 릴레이 PC 가 연결돼 있지 않음 (plan)", null);
        }
        lock.lock();
        try {
            if (pending.stream().filter(j -> kind.equals(j.kind())).count() >= PLAN_MAX) {
                throw new NpcLlmException("판단 줄이 꽉 참", null);
            }
        } finally {
            lock.unlock();
        }
        Map<String, Object> body = new LinkedHashMap<>(job == null ? Map.of() : job);
        body.keySet().retainAll(PLAN_KEYS);
        body.put("messages", List.copyOf(messages));
        body.put("purpose", purpose);
        Object content = submit(kind, body, timeout).get("content");
        return content instanceof String s ? s : "";
    }

    /** 판단 전용 PC(kinds 에 plan)가 붙어 있나. NPC 대화 PC · 자리 · 느림 판정과 상관없다 */
    @Override
    public boolean planReady() {
        return online(PLAN_KIND, null);
    }

    /** 말 벡터 작업 (embed: { text, model } → { vector }). 하는 릴레이가 없거나 실패하면 빈 값 → 모범 대답 없이 대답 */
    @Override
    public Optional<float[]> embed(String text) {
        if (!online("embed", null)) {
            return Optional.empty();
        }
        try {
            Object v = submit("embed", Map.of("text", text, "model", NpcExamples.EMBED_MODEL), EMBED_TIMEOUT).get("vector");
            if (!(v instanceof List<?> list) || list.isEmpty() || !list.stream().allMatch(Number.class::isInstance)) {
                return Optional.empty();
            }
            float[] out = new float[list.size()];
            for (int i = 0; i < out.length; i++) {
                out[i] = ((Number) list.get(i)).floatValue();
            }
            return Optional.of(out);
        } catch (NpcLlmException e) {
            return Optional.empty();
        }
    }

    /** 목소리 작업 (stt: { audio(base64), contentType } → { text } · tts: { text, speed, pitch } → { audio(base64) } | { unavailable }) */
    Map<String, Object> voice(String kind, Map<String, Object> body, Duration timeout) {
        return submit(kind, body, timeout);
    }

    private Map<String, Object> submit(String kind, Map<String, Object> body, Duration timeout) {
        return submit(kind, body, timeout, false);
    }

    private Map<String, Object> submit(String kind, Map<String, Object> body, Duration timeout, boolean low) {
        if (!online(kind, null)) {
            throw new NpcLlmException("NPC 릴레이 PC 가 연결돼 있지 않음 (" + kind + ")", null);
        }
        Job job = new Job(UUID.randomUUID().toString(), kind, body, new CompletableFuture<>(), clock.instant(),
                ConcurrentHashMap.newKeySet(), low);
        open.put(job.id(), job);
        try {
            enqueue(job, false);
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
            lock.lock();
            try {
                pending.remove(job);
            } finally {
                lock.unlock();
            }
        }
    }

    private void enqueue(Job job, boolean front) {
        lock.lock();
        try {
            if (!front && pending.size() >= QUEUE_MAX) {
                throw new NpcLlmException("NPC 릴레이 줄이 꽉 참", null);
            }
            if (front) {
                pending.addFirst(job);
            } else {
                pending.addLast(job);
            }
            arrived.signalAll();
        } finally {
            lock.unlock();
        }
    }

    /** 예전 릴레이 (이름 · 종류를 안 보냄): 기존 chat · stt · tts 만 가져간다 */
    Optional<Job> claim(Duration wait) throws InterruptedException {
        return claim(ANONYMOUS, LEGACY_KINDS, Duration.ZERO, wait);
    }

    /**
     * 릴레이 relayId 가 kinds 중 하나인 작업을 가져간다. minAge 보다 오래 기다린 작업만 (보조 PC), 자기가 실패한 작업은 빼고.
     * wait 동안 없으면 빈 값.
     */
    Optional<Job> claim(String relayId, Collection<String> kinds, Duration minAge, Duration wait) throws InterruptedException {
        return claim(relayId, kinds, minAge, wait, null);
    }

    /** status: 그 PC 의 상태 (있으면 저장해서 자리 수 · 관리자 화면에 쓴다) */
    Optional<Job> claim(String relayId, Collection<String> kinds, Duration minAge, Duration wait, Health status) throws InterruptedException {
        Set<String> can = kinds == null || kinds.isEmpty() ? LEGACY_KINDS : Set.copyOf(kinds);
        String id = relayId == null || relayId.isBlank() ? ANONYMOUS : relayId;
        if (status != null) {
            health.put(id, status);
        }
        touch(id, can);
        long deadline = System.nanoTime() + wait.toNanos();
        lock.lock();
        try {
            while (true) {
                Instant now = clock.instant();
                Duration soonest = null; // 아직 어려서 못 가져간 작업이 자랄 때까지
                // 낮은 줄 (S7): 이 릴레이가 가져갈 수 있는 보통 작업이 하나라도 있으면 생각 작업은 건너뛴다 (플레이어 대화 먼저)
                boolean urgent = pending.stream().anyMatch(j -> !j.low() && can.contains(j.kind()) && !j.failedBy().contains(id)
                        && open.containsKey(j.id()) && !j.result().isDone());
                for (var it = pending.iterator(); it.hasNext(); ) {
                    Job job = it.next();
                    if (!open.containsKey(job.id()) || job.result().isDone()) {
                        it.remove();
                        continue;
                    }
                    if (!can.contains(job.kind()) || job.failedBy().contains(id) || (job.low() && urgent)
                            || ("seat".equals(job.kind()) && !seatModelReady(id, (String) job.body().get("model")))) {
                        continue;
                    }
                    Duration age = Duration.between(job.at(), now);
                    if (age.compareTo(minAge) < 0) {
                        Duration left = minAge.minus(age);
                        soonest = soonest == null || left.compareTo(soonest) < 0 ? left : soonest;
                        continue;
                    }
                    it.remove();
                    return Optional.of(job);
                }
                long left = deadline - System.nanoTime();
                if (left <= 0) {
                    return Optional.empty();
                }
                arrived.awaitNanos(soonest == null ? left : Math.min(left, Math.max(1, soonest.toNanos())));
                touch(id, can);
            }
        } finally {
            lock.unlock();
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
        return fail(id, reason, null);
    }

    /** 실패: 그 종류를 하는 다른 PC 가 붙어 있으면 한 번 더 줄 맨 앞에 세운다. 아니면 바로 실패 (고정 대사 · 브라우저 목소리) */
    boolean fail(String id, String reason, String relayId) {
        Job job = open.get(id);
        if (job == null || job.result().isDone()) {
            return false;
        }
        String by = relayId == null || relayId.isBlank() ? ANONYMOUS : relayId;
        if (!ANONYMOUS.equals(by) && job.failedBy().size() < RETRY_MAX && online(job.kind(), by)) {
            job.failedBy().add(by);
            log.info("NPC 릴레이 {} 실패({}) → 다른 PC 에 다시 맡김 (kind={})", by, reason, job.kind());
            enqueue(job, true);
            return true;
        }
        return job.result().completeExceptionally(new IllegalStateException(reason == null ? "릴레이 실패" : reason));
    }

    /**
     * 모델 계열: 저장소 · 판(양자화 태그) · instruct 꼬리를 뗀 이름. 릴레이는 자기 NPC_RELAY_MODEL 이 이 계열일 때만 그걸 쓴다
     * (예: {@code hf.co/DevQuasar/kakaocorp.kanana-1.5-8b-instruct-2505-GGUF:Q4_K_M} → {@code kanana-1.5-8b}, {@code qwen3:8b} → {@code qwen3})
     */
    static String family(String model) {
        String name = model.toLowerCase(java.util.Locale.ROOT);
        name = name.substring(name.lastIndexOf('/') + 1);
        int colon = name.indexOf(':');
        name = colon < 0 ? name : name.substring(0, colon);
        name = name.replaceFirst("-gguf$", "").replaceFirst("^[a-z0-9]+\\.(?=[a-z])", "").replaceFirst("-instruct.*$", "");
        return name;
    }

    /** 릴레이에게 보낼 작업 내용. chat 은 Ollama /api/chat 본문에 그대로 쓴다 */
    Map<String, Object> payload(Job job) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("jobId", job.id());
        m.put("kind", job.kind());
        if ("chat".equals(job.kind())) {
            m.put("model", props.model()); // 기본 이름. 릴레이 NPC_RELAY_MODEL 이 있으면 같은 계열의 다른 판(양자화)을 쓴다
            m.put("modelFamily", family(props.model()));
            m.put("keepAlive", props.keepAlive());
            // 생각(think, 낮은 줄) 작업은 NPC 대화 칸 형식을 붙이지 않는다 — AgentMind 는 pick 칸을 찾는다 ({@link OllamaNpcLlm#think})
            if (!job.low() && OllamaNpcLlm.structured(props.model())) {
                m.put("format", OllamaNpcLlm.FORMAT);
            }
            m.put("options", OllamaNpcLlm.OPTIONS);
        }
        m.putAll(job.body());
        return m;
    }

    private void touch(String relayId, Set<String> kinds) {
        Instant now = clock.instant();
        Map<String, Instant> seen = relays.computeIfAbsent(relayId, id -> new ConcurrentHashMap<>());
        for (String kind : kinds) {
            Instant before = seen.put(kind, now);
            if (before == null || before.isBefore(now.minus(ONLINE))) {
                Health h = health.get(relayId);
                String model = h == null || h.model() == null || h.model().isBlank() ? props.model() : h.model();
                log.info("NPC 릴레이 연결됨: {} kind={} (model={})", relayId, kind, model);
            }
        }
        Instant stale = now.minus(ONLINE.multipliedBy(10));
        relays.values().forEach(m -> m.values().removeIf(at -> at.isBefore(stale)));
        relays.values().removeIf(Map::isEmpty);
    }
}
