package com.ssafy.seoulisland.generation.ops;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.config.GenerationProperties;
import com.ssafy.seoulisland.generation.FilePurpose;
import com.ssafy.seoulisland.generation.UploadedFile;
import com.ssafy.seoulisland.generation.UploadedFileRepository;
import com.ssafy.seoulisland.storage.ObjectStorage;

/**
 * 보존 기간이 지난 임시 파일 정리.
 *
 * <p>저장하지 않은 원본 사진과 생성 결과는 7일 뒤 지운다 (docs/mvp.md:376).
 * <b>구매한 파일은 저장 트랜잭션에서 {@code expires_at} 이 NULL 로 풀리므로 애초에
 * 대상에 들어오지 않는다.</b> 이 한 가지가 "산 차가 사라지지 않는다"를 보장한다.
 *
 * <p>행은 지우지 않고 object storage 의 실제 파일만 지운다. 구매한 자산의 계보가
 * {@code generated_assets → generation_jobs → generation_job_inputs → uploaded_files}
 * 로 이어지는데, 중간 행이 사라지면 "이 차가 어떤 사진에서 나왔나"를 설명할 수 없게 된다
 * (docs/mvp.md:444). 사용자 사진 자체는 스토리지에서 사라지므로 개인정보는 남지 않는다.
 *
 * <p>차량 꾸미기 파일(V26)도 같은 표시로 정리한다 (docs/api/vehicle-customization-api.md §8).
 * <ul>
 *   <li>decal derivative({@code CUSTOMIZATION_DECAL}) — 참조하는 preset 이 있는 동안 영구다. 마지막 참조가
 *       사라지면 보존 기간(7일)이 시작되고 그 뒤 지운다. <b>참조 중인 derivative 는 지우지 않는다</b> —
 *       지우기 직전에 행을 잠그고 참조를 다시 확인한다.</li>
 *   <li>합성 PNG cache({@code CUSTOMIZATION_PREVIEW}) — preset version 과 맞지 않게 된 cache, preset 과 함께
 *       연결이 끊긴 cache 는 바로 만료시킨다. 언제든 다시 만들 수 있다.</li>
 *   <li>사진 분석 원본은 {@code GENERATION_SOURCE} 라 기존 7일 정리를 그대로 따른다. 분석 결과 후보는 남는다.</li>
 * </ul>
 *
 * <p>단일 인스턴스를 전제한다. 여러 대로 늘리면 이 스케줄러에 잠금이 필요하다.
 */
@Component
public class RetentionCleanup {

    /** 예약 작업 관문: main 역할에서만 · advisory lock 으로 한 번만 (1번 작업 3단계). new 로 만든 테스트에서는 null */
    private com.ssafy.seoulisland.ops.role.MainJobGate mainJobGate;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void mainJobGate(com.ssafy.seoulisland.ops.role.MainJobGate gate) { this.mainJobGate = gate; }

    private static final Logger log = LoggerFactory.getLogger(RetentionCleanup.class);

    /** 한 번에 너무 많이 지우면 스토리지 호출이 길어진다. 다음 주기에 이어서 한다. */
    private static final int BATCH = 200;

    private final UploadedFileRepository files;
    private final ObjectStorage storage;
    private final JdbcTemplate jdbc;
    private final GenerationProperties generation;

    public RetentionCleanup(UploadedFileRepository files, ObjectStorage storage, JdbcTemplate jdbc,
            GenerationProperties generation) {
        this.files = files;
        this.storage = storage;
        this.jdbc = jdbc;
        this.generation = generation;
    }

    @Scheduled(fixedDelayString = "${app.generation.cleanup-interval-ms:300000}")
    @Transactional
    public void purgeExpired() {
        com.ssafy.seoulisland.ops.role.MainJobGate.run(mainJobGate, "generation-retention", this::purgeExpiredNow);
    }

    void purgeExpiredNow() {
        purge(Instant.now());
    }

    /** 지운 파일 수를 돌려준다. 테스트와 스케줄러가 함께 쓴다. */
    @Transactional
    public int purge(Instant now) {
        expireCustomizationFiles(now);
        List<UploadedFile> expired = files.findByExpiresAtBeforeAndPurgedAtIsNull(now);
        int purged = 0;
        for (UploadedFile file : expired) {
            if (purged >= BATCH) {
                break;
            }
            if (file.getPurpose() == FilePurpose.CUSTOMIZATION_DECAL && !stillUnreferenced(file)) {
                continue;
            }
            try {
                storage.delete(file.getStorageKey());
            } catch (RuntimeException e) {
                // 스토리지가 일시적으로 죽었을 수 있다. 표시하지 않고 두면 다음 주기에 다시 온다.
                log.warn("임시 파일을 지우지 못했습니다 fileId={} ({})", file.getId(), e.getMessage());
                continue;
            }
            file.markPurged(now);
            purged++;
        }
        if (purged > 0) {
            log.info("보존 기간이 지난 임시 파일 {}개를 지웠습니다", purged);
        }
        return purged;
    }

    /**
     * 꾸미기 파일의 만료 표시를 실제 참조 상태에 맞춘다.
     *
     * <p>앱 경로(preset 삭제·거래 정리)가 이미 표시하지만, FK cascade 처럼 앱을 거치지 않는 삭제가 있어
     * 정리 전에 한 번 더 맞춘다.
     */
    public void expireCustomizationFiles(Instant now) {
        Timestamp nowTs = Timestamp.from(now);
        // 1) 참조 중인 decal 은 영구.
        jdbc.update("""
                UPDATE uploaded_files u SET expires_at = NULL
                 WHERE u.purpose = 'CUSTOMIZATION_DECAL' AND u.expires_at IS NOT NULL AND u.purged_at IS NULL
                   AND EXISTS (SELECT 1 FROM vehicle_customization_decals r WHERE r.decal_file_id = u.id)
                """);
        // 2) 참조가 없는데 영구로 남은 decal 은 지금부터 보존 기간을 센다.
        jdbc.update("""
                UPDATE uploaded_files u SET expires_at = ?
                 WHERE u.purpose = 'CUSTOMIZATION_DECAL' AND u.expires_at IS NULL AND u.purged_at IS NULL
                   AND NOT EXISTS (SELECT 1 FROM vehicle_customization_decals r WHERE r.decal_file_id = u.id)
                """, Timestamp.from(now.plus(generation.retention())));
        // 3) preset version·템플릿과 맞지 않게 된 cache 는 행을 지우고 파일을 바로 만료시킨다.
        jdbc.update("""
                WITH stale AS (
                    DELETE FROM vehicle_customization_artifacts a
                     USING vehicle_customizations c
                     WHERE c.id = a.customization_id
                       AND (a.customization_version <> c.version OR a.template_version <> c.template_version)
                    RETURNING a.file_id)
                UPDATE uploaded_files SET expires_at = ? WHERE id IN (SELECT file_id FROM stale)
                """, nowTs);
        // 4) 연결이 끊긴 cache 파일 (preset 이 cascade 로 사라진 경우)
        jdbc.update("""
                UPDATE uploaded_files u SET expires_at = ?
                 WHERE u.purpose = 'CUSTOMIZATION_PREVIEW' AND u.expires_at IS NULL AND u.purged_at IS NULL
                   AND NOT EXISTS (SELECT 1 FROM vehicle_customization_artifacts a WHERE a.file_id = u.id)
                """, nowTs);
        // 5) 9단계: 자동차 사진 분석이 끝나 다시 쓸 일이 없는 원본은 7일을 기다리지 않고 1시간 뒤 정리한다.
        //    다시 쓸 일 = 진행 중 · 재시도할 수 있는 실패/시간 초과(시도 3번 전). 다른 기능(3D 생성 입력 ·
        //    내 그림 스티커 원본 · 그린 탈것)이 같은 업로드를 쓰면 그 기능의 보존 규칙을 따른다.
        jdbc.update("""
                UPDATE uploaded_files u SET expires_at = ?
                 WHERE u.purged_at IS NULL AND u.expires_at > ?
                   AND EXISTS (SELECT 1 FROM photo_analysis_jobs_view j WHERE j.source_file_id = u.id)
                   AND NOT EXISTS (SELECT 1 FROM photo_analysis_jobs_view j WHERE j.source_file_id = u.id
                        AND (j.status IN ('QUEUED', 'ANALYZING', 'REMOVING_BACKGROUND', 'EXTRACTING_STYLE', 'GENERATING')
                             OR (j.status = 'TIMEOUT' AND j.attempt < 3)
                             OR (j.status = 'FAILED' AND j.retryable AND j.attempt < 3)))
                   AND NOT EXISTS (SELECT 1 FROM generation_job_inputs g WHERE g.uploaded_file_id = u.id)
                   AND NOT EXISTS (SELECT 1 FROM customization_decal_files d WHERE d.source_file_id = u.id)
                   AND NOT EXISTS (SELECT 1 FROM drawn_vehicles v WHERE v.source_file_id = u.id OR v.side_source_file_id = u.id)
                """, Timestamp.from(now.plus(PHOTO_GRACE)), Timestamp.from(now.plus(PHOTO_GRACE)));
    }

    /** 끝난 사진 분석 원본을 남겨 두는 시간 (결과 화면에서 다시 보거나 바로 지울 수 있게) */
    static final java.time.Duration PHOTO_GRACE = java.time.Duration.ofHours(1);

    /**
     * 지우기 직전 확인. 행을 잠그고 참조가 없는지·아직 만료 상태인지 다시 본다. preset 이 decal 을 참조하는
     * 트랜잭션도 같은 행을 잠그므로, 둘이 겹쳐도 "참조된 파일을 지우는" 순서는 생기지 않는다.
     */
    private boolean stillUnreferenced(UploadedFile file) {
        return !jdbc.queryForList("""
                SELECT u.id FROM uploaded_files u
                 WHERE u.id = ? AND u.expires_at IS NOT NULL AND u.purged_at IS NULL
                   AND NOT EXISTS (SELECT 1 FROM vehicle_customization_decals r WHERE r.decal_file_id = u.id)
                   FOR UPDATE OF u
                """, file.getId()).isEmpty();
    }
}
