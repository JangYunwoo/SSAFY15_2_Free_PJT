package com.ssafy.seoulisland.market;

import java.time.Duration;
import java.time.Instant;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * 장터 자동 심사 (임시).
 *
 * <p>사람이 보는 심사 화면이 생기기 전까지, 올라온 지 {@code app.market.auto-approve-after-ms}
 * 가 지난 대기 작품을 전부 통과시킨다. 올리자마자 보이지 않고 "심사 중" 단계를 거치는 흐름을
 * 화면에서 미리 확인하려는 대역이다. 거절은 하지 않는다.
 *
 * <p>단일 인스턴스를 전제한다. 다만 한 번의 UPDATE 로 처리하므로 여러 대가 동시에 돌아도
 * 같은 작품을 두 번 바꿀 뿐 결과는 같다.
 */
@Component
public class MarketReviewJob {

    private static final Logger log = LoggerFactory.getLogger(MarketReviewJob.class);

    private final MarketListingRepository listings;
    private final Duration approveAfter;

    public MarketReviewJob(MarketListingRepository listings,
            @Value("${app.market.auto-approve-after-ms:4000}") long approveAfterMs) {
        this.listings = listings;
        this.approveAfter = Duration.ofMillis(approveAfterMs);
    }

    @Scheduled(fixedDelayString = "${app.market.review-interval-ms:2000}")
    @Transactional
    public void approveDue() {
        approve(Instant.now());
    }

    /** 통과시킨 작품 수를 돌려준다. 테스트와 스케줄러가 함께 쓴다. */
    @Transactional
    public int approve(Instant now) {
        int approved = listings.approvePendingBefore(now.minus(approveAfter), now,
                ReviewStatus.PENDING, ReviewStatus.APPROVED);
        if (approved > 0) {
            log.info("장터 작품 {}개를 자동 심사로 통과시켰습니다", approved);
        }
        return approved;
    }
}
