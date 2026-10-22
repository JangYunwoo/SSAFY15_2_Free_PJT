package com.ssafy.seoulisland.property;

import java.time.Duration;
import java.time.Instant;

import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 부동산 분당 순수익 계산 (서버 시간 · 완전한 1분 단위).
 *
 * <pre>
 * elapsedSeconds = max(0, now - cursor)
 * wholeMinutes     = min(floor(elapsedSeconds / 60), capMinutes)
 * netPerMinute     = max(income - maintenance, 0)
 * claimable      = wholeMinutes * netPerMinute   (overflow → ARITHMETIC_OVERFLOW)
 * </pre>
 *
 * 수입과 유지비를 따로 내림하지 않는다. 짧게 자주 받아도 한 번에 받는 것과 결과가 같다.
 * 적자는 0 이다 (잔액을 빼거나 몰수하지 않는다). ACTIVE 가 아니면 언제나 0 이다.
 */
public final class PropertyIncome {
    static final long MINUTE_SECONDS = 60;

    private PropertyIncome() {}

    /**
     * @param wholeMinutes 이번에 정산한 완전한 분 (0 이면 커서를 옮기지 않는다)
     * @param amount     지급액
     * @param cursor     정산 뒤 커서. cap 미만이면 정산한 분만큼만 옮겨 남은 초를 보존하고,
     *                   cap 에 닿으면 now 로 옮겨 넘친 시간을 버린다
     */
    public record Settlement(long wholeMinutes, long amount, Instant cursor) {
        public boolean moves() { return wholeMinutes > 0; }
    }

    public static long net(long income, long maintenance) { return Math.max(income - maintenance, 0); }

    public static Settlement settle(Instant cursor, Instant now, long income, long maintenance, int capMinutes, boolean active) {
        if (!active) return new Settlement(0, 0, cursor);
        long elapsed = Math.max(0, Duration.between(cursor, now).getSeconds());
        long full = elapsed / MINUTE_SECONDS;
        if (full == 0) return new Settlement(0, 0, cursor);
        long minutes = Math.min(full, capMinutes);
        long amount = multiply(minutes, net(income, maintenance));
        Instant next = full >= capMinutes ? now : cursor.plusSeconds(minutes * MINUTE_SECONDS);
        return new Settlement(minutes, amount, next);
    }

    /** 다음에 지금 받으면 받을 금액 (커서·원장 변경 없음). 목록·관리 화면용. */
    public static long claimable(Instant cursor, Instant now, long income, long maintenance, int capMinutes, boolean active) {
        return settle(cursor, now, income, maintenance, capMinutes, active).amount();
    }

    public static long multiply(long a, long b) {
        try { return Math.multiplyExact(a, b); }
        catch (ArithmeticException e) { throw overflow(); }
    }

    public static long add(long a, long b) {
        try { return Math.addExact(a, b); }
        catch (ArithmeticException e) { throw overflow(); }
    }

    static ApiProblem overflow() {
        return new ApiProblem(409, "ARITHMETIC_OVERFLOW", "금액이 허용 범위를 넘었습니다.");
    }

    /** 판매 견적. 가격은 v1 에서 분양가(base_price) 그대로다. */
    public record Quote(long currentPrice, long gross, long fee, long payout, Long paybackMinutes) {}

    public static Quote quote(long currentPrice, int sellRateBp, int sellFeeBp, long netPerMinute) {
        long gross = multiply(currentPrice, sellRateBp) / 10_000;
        long fee = multiply(currentPrice, sellFeeBp) / 10_000;
        return new Quote(currentPrice, gross, fee, Math.max(gross - fee, 0), payback(currentPrice, netPerMinute));
    }

    /** 순수익만으로 가격을 회수하는 분 (올림). 순수익 0 이면 null. */
    public static Long payback(long price, long netPerMinute) {
        return netPerMinute == 0 ? null : (price + netPerMinute - 1) / netPerMinute;
    }
}
