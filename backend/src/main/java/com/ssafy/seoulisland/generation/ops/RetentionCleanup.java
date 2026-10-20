package com.ssafy.seoulisland.generation.ops;

import java.time.Instant;
import java.util.List;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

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
 * <p>단일 인스턴스를 전제한다. 여러 대로 늘리면 이 스케줄러에 잠금이 필요하다.
 */
@Component
public class RetentionCleanup {

    private static final Logger log = LoggerFactory.getLogger(RetentionCleanup.class);

    /** 한 번에 너무 많이 지우면 스토리지 호출이 길어진다. 다음 주기에 이어서 한다. */
    private static final int BATCH = 200;

    private final UploadedFileRepository files;
    private final ObjectStorage storage;

    public RetentionCleanup(UploadedFileRepository files, ObjectStorage storage) {
        this.files = files;
        this.storage = storage;
    }

    @Scheduled(fixedDelayString = "${app.generation.cleanup-interval-ms:300000}")
    @Transactional
    public void purgeExpired() {
        purge(Instant.now());
    }

    /** 지운 파일 수를 돌려준다. 테스트와 스케줄러가 함께 쓴다. */
    @Transactional
    public int purge(Instant now) {
        List<UploadedFile> expired = files.findByExpiresAtBeforeAndPurgedAtIsNull(now);
        int purged = 0;
        for (UploadedFile file : expired) {
            if (purged >= BATCH) {
                break;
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
}
