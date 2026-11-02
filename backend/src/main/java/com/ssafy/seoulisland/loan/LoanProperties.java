package com.ssafy.seoulisland.loan;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;
import org.springframework.validation.annotation.Validated;

/**
 * 동글스울 은행 대출 조건 (`app.loan.*`, 11번 4-b). 기본값은 모두 예전 상수와 같다.
 * 이자율 · 기한 · 유예는 새 대출에만 쓰인다 — 빌릴 때 대출 행(daily_rate_bps · due_at · foreclose_at)에 저장한다.
 * 범위를 벗어나면 서버가 뜨지 않는다.
 *
 * @param dayMinutes   하루 길이(분). 이자 · 기한 · 압류 시각을 센다 (`LOAN_DAY_MINUTES`, 테스트 · 개발용). 기본 1440
 * @param ltvPct       한 집에 걸린 남은 원금 합 상한 (집값의 %, `LOAN_LTV_PCT`). 기본 70
 * @param dailyRateBps 남은 원금에 붙는 하루 이자 (bp, `LOAN_DAILY_RATE_BPS`). 기본 100 = 1%
 * @param termDays     기한 (일). 기본 14
 * @param graceDays    기한 뒤 압류까지 유예 (일). 기본 7
 * @param minCash      현금 대출 1회 최소. 기본 10
 * @param maxCash      현금 대출 1회 최대. 기본 500 (min-cash 이상)
 * @param maxActive    동시에 가질 수 있는 대출 수. 기본 3
 */
@Validated
@ConfigurationProperties(prefix = "app.loan")
public record LoanProperties(
        @Min(1) @Max(10_080) @DefaultValue("1440") long dayMinutes,
        @Min(1) @Max(99) @DefaultValue("70") int ltvPct,
        @Min(0) @Max(10_000) @DefaultValue("100") int dailyRateBps,
        @Min(1) @Max(365) @DefaultValue("14") int termDays,
        @Min(0) @Max(365) @DefaultValue("7") int graceDays,
        @Min(0) @DefaultValue("10") long minCash,
        @Min(0) @DefaultValue("500") long maxCash,
        @Min(1) @Max(100) @DefaultValue("3") int maxActive) {

    public LoanProperties {
        if (maxCash < minCash)
            throw new IllegalArgumentException("app.loan.max-cash(" + maxCash + ") 는 app.loan.min-cash(" + minCash + ") 이상이어야 합니다.");
    }

    /** 기본값 (예전 상수). 스프링 없이 만드는 단위 테스트용. */
    public static LoanProperties defaults() {
        return new LoanProperties(1440, 70, 100, 14, 7, 10, 500, 3);
    }
}
