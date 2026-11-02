package com.ssafy.seoulisland.story;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;
import org.springframework.validation.annotation.Validated;

/**
 * 첫 집 · 장기 목표 속도 장치 (`app.story.*`, 11번 4-c). 기본값은 모두 예전 동작과 같다 — 운영 값은 환경 변수로만 켠다.
 * 범위를 벗어나면 서버가 뜨지 않는다.
 *
 * @param firstHomeRepayBps     4장 `REPAY_STORY_LOAN` 통과에 필요한 스토리 대출 원금 상환 비율 (`STORY_FIRST_HOME_REPAY_BPS`, 0~10000).
 *                              0 = 1냥이라도 갚으면 (예전 동작 · 기본), 10000 = 다 갚아 PAID 여야 (설계 D4). 이자로 낸 돈은 세지 않는다
 * @param firstHomeMinLoan      4장 `BUY_FIRST_HOME` 으로 인정하는 대출 원금 최솟값 (`STORY_FIRST_HOME_MIN_LOAN`, 1 이상). 기본 100
 * @param premiumRequiresNoLoan 프리미엄 아파트 장기 목표에 "그 펜트하우스가 담보인 ACTIVE 대출 없음"을 요구할지
 *                              (`STORY_PREMIUM_REQUIRES_NO_LOAN`). 기본 false (예전: 기한 지난 대출만 막음)
 */
@Validated
@ConfigurationProperties(prefix = "app.story")
public record StoryPacingProperties(
        @Min(0) @Max(10_000) @DefaultValue("0") int firstHomeRepayBps,
        @Min(1) @Max(1_000_000_000) @DefaultValue("100") long firstHomeMinLoan,
        @DefaultValue("false") boolean premiumRequiresNoLoan) {

    /** 기본값 (예전 동작). 스프링 없이 만드는 단위 테스트용. */
    public static StoryPacingProperties defaults() {
        return new StoryPacingProperties(0, 100, false);
    }

    /** 원금 principal 인 스토리 대출에서 갚아야 하는 원금 (올림). bps 0 이면 0 (= 아무 상환이나). */
    public long requiredPrincipal(long principal) {
        if (firstHomeRepayBps >= 10_000) return principal;
        return Math.ceilDiv(Math.multiplyExact(principal, (long) firstHomeRepayBps), 10_000L);
    }
}
