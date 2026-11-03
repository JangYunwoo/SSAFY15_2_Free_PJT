package com.ssafy.seoulisland.loan;

import java.time.Duration;
import java.time.Instant;

/**
 * 동글서울 은행 대출 규칙 (v1). 진짜 은행처럼: 이자 · 기한 · 연체 · 압류.
 * 아래 숫자는 기본값이다 — 값은 {@link LoanProperties} (`app.loan.*`) 에서 오고, 여기 계산 함수는 값을 인자로 받는 순수 함수다.
 *
 * <ul>
 *   <li>담보는 내 집 한 채. 집을 살 때 모자란 만큼(주택담보) 또는 가진 집을 담보로 현금을 빌린다.</li>
 *   <li>한 집에 걸린 남은 원금 합계는 집값의 70% 까지 (LTV). 현금 대출은 한 번에 10~500냥.</li>
 *   <li>남은 원금에 하루 1% 단리. 실제 시간으로 하루가 지날 때마다 붙고, 1냥 아래는 올림.</li>
 *   <li>빌린 날부터 14일 안에 갚는다. 그 뒤 7일 안에도 다 못 갚으면 담보 집을 압류한다. 그동안 갚은 돈은 돌려주지 않는다.</li>
 *   <li>갚을 때는 이자부터, 남는 만큼 원금. 언제든 일부·전부 갚을 수 있다.</li>
 *   <li>연체 중인 대출이 있으면 새로 빌릴 수 없고, 동시에 3건까지만 빌릴 수 있다.</li>
 * </ul>
 */
public final class LoanRules {
    /** 상환 안내 메일: 빌린 지 이만큼 지나면 첫 안내 (D7 · 14일 기한의 절반). */
    public static final int REMIND_AFTER_DAYS = 7;
    /** 상환 안내 메일: 기한 이만큼 전에 두 번째 안내 (D12). 기한이 지나면 연체 안내 한 번 (압류 전). */
    public static final int REMIND_BEFORE_DUE_DAYS = 2;

    private LoanRules() {}

    /** 이 집을 담보로 더 빌릴 수 있는 원금 한도 (집값의 ltvPct% 에서 이미 걸린 남은 원금 제외). */
    public static long headroom(long housePrice, long outstanding, int ltvPct) {
        return Math.max(0, housePrice * ltvPct / 100 - outstanding);
    }

    /** 현금 대출 한 번에 빌릴 수 있는 금액 = min(1회 최대, 이 집 남은 한도). */
    public static long cashLimit(long housePrice, long outstanding, int ltvPct, long maxCash) {
        return Math.min(maxCash, headroom(housePrice, outstanding, ltvPct));
    }

    /** 남은 원금에 붙는 하루 이자 (1냥 아래 올림, 원금 0 이면 0). */
    public static long dailyInterest(long principalLeft, int rateBps) {
        if (principalLeft <= 0 || rateBps <= 0) return 0;
        return (principalLeft * rateBps + 9_999) / 10_000;
    }

    public record Accrual(long days, long interest, Instant accruedUntil) {}

    /**
     * accruedUntil 뒤로 now 까지 꽉 찬 날 수만큼 이자. 압류 시각 뒤로는 붙이지 않는다.
     * 남는 반나절은 다음 계산 때로 넘긴다 (accruedUntil 을 꽉 찬 날만큼만 옮김).
     */
    public static Accrual accrue(long principalLeft, int rateBps, Instant accruedUntil, Instant now, Instant forecloseAt, Duration day) {
        Instant end = now.isBefore(forecloseAt) ? now : forecloseAt;
        if (!end.isAfter(accruedUntil)) return new Accrual(0, 0, accruedUntil);
        long days = Duration.between(accruedUntil, end).toMillis() / day.toMillis();
        return new Accrual(days, days * dailyInterest(principalLeft, rateBps), accruedUntil.plus(day.multipliedBy(days)));
    }

    public record Payment(long interest, long principal) {
        public long total() { return interest + principal; }
    }

    /** 갚을 금액을 이자 먼저, 남는 만큼 원금으로 나눈다. 갚을 돈보다 많이 내면 갚을 돈까지만. */
    public static Payment split(long amount, long interestLeft, long principalLeft) {
        long pay = Math.max(0, Math.min(amount, interestLeft + principalLeft));
        long interest = Math.min(pay, interestLeft);
        return new Payment(interest, pay - interest);
    }
}
