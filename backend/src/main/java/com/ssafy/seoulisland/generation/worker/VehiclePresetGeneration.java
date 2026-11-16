package com.ssafy.seoulisland.generation.worker;

import java.io.IOException;
import java.io.InputStream;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.ClassPathResource;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import com.ssafy.seoulisland.generation.GenerationJob;
import com.ssafy.seoulisland.generation.GenerationJobInputRepository;
import com.ssafy.seoulisland.generation.GenerationJobRepository;
import com.ssafy.seoulisland.generation.GenerationMode;
import com.ssafy.seoulisland.generation.JobStatus;
import com.ssafy.seoulisland.generation.validation.GlbValidator;
import com.ssafy.seoulisland.ops.role.MainJobGate;
import com.ssafy.seoulisland.vehicle.VehicleAppearance;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * 그림 모드(GAME_DESIGN) 미리 만든 차 (1116).
 *
 * <p>그림을 넣으면 AI(2D · 3D)를 쓰지 않는다. 작업을 서버가 맡아({@value #WORKER_ID} lease) 잠깐 기다린 뒤
 * 미리 넣어 둔 차 GLB 중 하나로 끝낸다. 같은 그림(입력 파일 checksum)이면 늘 같은 차다.
 * 결과는 worker 결과와 같은 길(파일 행 · 저장소 · GLB 검사 · artifact · 정산)로 남아, 저장 · 내 차 · 섬에서 그대로 쓰인다.
 *
 * <p>차 파일의 재질 이름이 곧 부위다(body · secondary · trim · light-head · light-tail). 외형 능력
 * {@code material-slot-v1} 로 저장되어 부위마다 색을 바꿀 수 있다.
 *
 * <p>플래그 {@code app.vehicle-preset.enabled} (VEHICLE_PRESET_ENABLED, 기본 켜짐). 끄면 예전처럼 GPU worker 가 만든다.
 * 이미 서버가 맡은 작업은 끝까지 마친다.
 */
@Service
public class VehiclePresetGeneration {

    private static final Logger log = LoggerFactory.getLogger(VehiclePresetGeneration.class);

    /** 작업 lease 의 worker id. GPU worker id 와 겹치지 않는다 */
    public static final String WORKER_ID = "server-vehicle-preset";
    private static final String CATALOG = "vehicle-presets/catalog.json";
    /** 서버가 죽어도 이 시간 뒤에는 기존 lease 회수가 작업을 되돌린다 */
    private static final Duration LEASE = Duration.ofMinutes(15);

    public record Preset(String id, byte[] glb, byte[] thumbnail, int polygonCount, BigDecimal widthM,
            BigDecimal heightM, BigDecimal lengthM, List<String> slots) {
    }

    private final GenerationJobRepository jobs;
    private final GenerationJobInputRepository jobInputs;
    private final WorkerJobService results;
    private final ObjectMapper json;
    private final boolean enabled;
    private final Duration delay;
    private volatile List<Preset> presets;
    private final org.springframework.transaction.support.TransactionTemplate tx;
    private MainJobGate gate;

    public VehiclePresetGeneration(GenerationJobRepository jobs, GenerationJobInputRepository jobInputs,
            WorkerJobService results, ObjectMapper json,
            org.springframework.transaction.PlatformTransactionManager transactions,
            @Value("${app.vehicle-preset.enabled:true}") boolean enabled,
            @Value("${app.vehicle-preset.delay-ms:5000}") long delayMs) {
        this.jobs = jobs;
        this.jobInputs = jobInputs;
        this.results = results;
        this.json = json;
        this.tx = new org.springframework.transaction.support.TransactionTemplate(transactions);
        this.enabled = enabled;
        this.delay = Duration.ofMillis(Math.max(0, delayMs));
    }

    @Autowired(required = false)
    void gate(MainJobGate gate) { this.gate = gate; }

    /** 이 모드의 새 작업을 서버가 맡는지 (켜져 있고 그림 모드) */
    public boolean applies(GenerationMode mode) {
        return enabled && mode == GenerationMode.GAME_DESIGN;
    }

    /** 접수 직후 (같은 트랜잭션): 서버가 작업을 맡는다. GPU worker 가 집어 가지 못하고, 대기열 회수도 건드리지 않는다 */
    public void start(GenerationJob job) {
        Instant now = Instant.now();
        job.assignLease(WORKER_ID, LeaseTokens.hash(LeaseTokens.issue()), now.plus(LEASE), now);
        job.progress(JobStatus.GENERATING, 30, now);
    }

    /** 작업마다 따로 커밋한다: 한 작업이 실패해도 다른 작업은 끝난다 (실패한 작업은 다음 틱에 다시) */
    @Scheduled(fixedDelayString = "${app.vehicle-preset.tick-ms:1000}")
    public void scheduled() { MainJobGate.run(gate, "vehicle-preset-complete", this::completeDue); }

    /** 기다린 시간이 지난 작업을 끝낸다. 끝낸 수 */
    public int completeDue() {
        int done = 0;
        for (UUID id : jobs.findServerJobsDue(WORKER_ID, Instant.now().minus(delay), 20)) {
            try {
                Boolean finished = tx.execute(status -> completeOne(id));
                if (Boolean.TRUE.equals(finished)) done++;
            } catch (RuntimeException e) {
                log.warn("vehicle preset job {} could not be completed: {}", id, e.toString());
            }
        }
        return done;
    }

    private boolean completeOne(UUID id) {
        GenerationJob job = jobs.findByIdForUpdate(id).orElse(null);
        // 잠그는 사이 다른 노드 · 회수가 먼저 처리했으면 그대로 둔다
        if (job == null || job.isTerminal() || !WORKER_ID.equals(job.getLeasedBy())) return false;
        if (job.cancelRequested()) {
            results.cancelOnServer(job, WORKER_ID);
            return true;
        }
        Preset preset = pick(job.getId());
        Map<String, Object> capability = new LinkedHashMap<>();
        capability.put("schemaVersion", VehicleAppearance.SCHEMA_VERSION);
        capability.put("primaryPaint", VehicleAppearance.PRIMARY_PAINT_MATERIAL_SLOT);
        capability.put("slots", preset.slots());
        Map<String, Object> metadata = new LinkedHashMap<>();
        metadata.put("provider", "preset");
        metadata.put("preset", preset.id());
        metadata.put("bodySource", "preset");
        results.completeOnServer(job, WORKER_ID, preset.glb(), preset.thumbnail(),
                new GlbValidator.Reported(preset.polygonCount(), preset.glb().length,
                        preset.widthM(), preset.heightM(), preset.lengthM()),
                capability, metadata);
        log.info("vehicle preset job {} -> {} ({})", job.getId(), preset.id(), job.getStatus());
        return true;
    }

    /** 같은 입력 파일들이면 같은 차 (입력 순서와 상관없음) */
    Preset pick(UUID jobId) {
        List<Preset> all = presets();
        List<String> sums = new ArrayList<>();
        jobInputs.findWithFilesByJobId(jobId).forEach(input -> {
            String sum = input.getUploadedFile().getChecksum();
            sums.add(sum == null ? input.getUploadedFile().getId().toString() : sum);
        });
        sums.sort(null);
        return all.get(index(String.join(",", sums), all.size()));
    }

    static int index(String key, int size) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(key.getBytes(StandardCharsets.UTF_8));
            int value = ((digest[0] & 0xff) << 24) | ((digest[1] & 0xff) << 16) | ((digest[2] & 0xff) << 8) | (digest[3] & 0xff);
            return Math.floorMod(value, size);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    /** 리소스의 차 목록 (처음 한 번 읽음) */
    public List<Preset> presets() {
        List<Preset> loaded = presets;
        if (loaded != null) return loaded;
        synchronized (this) {
            if (presets == null) presets = load();
            return presets;
        }
    }

    private List<Preset> load() {
        try {
            JsonNode catalog = json.readTree(read(CATALOG));
            List<Preset> out = new ArrayList<>();
            for (JsonNode item : catalog.path("presets")) {
                List<String> slots = new ArrayList<>();
                item.path("paintSlots").forEach(slot -> slots.add(slot.stringValue()));
                String thumbnail = item.path("thumbnail").isString() ? item.path("thumbnail").stringValue() : null;
                out.add(new Preset(item.path("id").stringValue(), read("vehicle-presets/" + item.path("glb").stringValue()),
                        thumbnail == null ? null : read("vehicle-presets/" + thumbnail),
                        item.path("polygonCount").asInt(), item.path("widthM").decimalValue(),
                        item.path("heightM").decimalValue(), item.path("lengthM").decimalValue(), List.copyOf(slots)));
            }
            if (out.isEmpty()) throw new IllegalStateException("vehicle-presets 가 비어 있습니다");
            return List.copyOf(out);
        } catch (IOException e) {
            throw new IllegalStateException("vehicle-presets 를 읽지 못했습니다", e);
        }
    }

    private static byte[] read(String path) throws IOException {
        try (InputStream in = new ClassPathResource(path).getInputStream()) {
            return in.readAllBytes();
        }
    }
}
