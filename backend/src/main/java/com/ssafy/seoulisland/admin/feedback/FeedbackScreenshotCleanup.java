package com.ssafy.seoulisland.admin.feedback;

import java.time.Instant;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * 업로드 URL 을 받고 10분 안에 티켓에 붙지 않은 스크린샷을 지운다 (파일 + 행). 한 시간마다.
 * 스토리지가 잠깐 안 되면 다음 차례에 다시 한다.
 */
@Component
public class FeedbackScreenshotCleanup {

    /** 예약 작업 관문: main 역할에서만 · advisory lock 으로 한 번만 (1번 작업 3단계). new 로 만든 테스트에서는 null */
    private com.ssafy.seoulisland.ops.role.MainJobGate mainJobGate;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void mainJobGate(com.ssafy.seoulisland.ops.role.MainJobGate gate) { this.mainJobGate = gate; }

    private static final Logger log = LoggerFactory.getLogger(FeedbackScreenshotCleanup.class);

    private final FeedbackService feedback;

    public FeedbackScreenshotCleanup(FeedbackService feedback) {
        this.feedback = feedback;
    }

    @Scheduled(fixedDelayString = "${app.feedback.cleanup-interval-ms:3600000}",
            initialDelayString = "${app.feedback.cleanup-interval-ms:3600000}")
    public void run() {
        com.ssafy.seoulisland.ops.role.MainJobGate.run(mainJobGate, "feedback-screenshot-cleanup", this::runNow);
    }

    void runNow() {
        try {
            int n = feedback.purgeOrphans(Instant.now());
            if (n > 0) {
                log.info("feedback.screenshot.purged count={}", n);
            }
        } catch (RuntimeException e) {
            log.warn("feedback.screenshot.purge_failed {}", e.toString());
        }
    }
}
