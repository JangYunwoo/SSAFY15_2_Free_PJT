package com.ssafy.seoulisland.admin.economy;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

/**
 * 이상 거래 규칙 (13번 8장, 기본안). 일 배치가 DB 에서 모은 숫자를 받아 걸리는지만 판정한다 (DB 를 모르는 순수 함수).
 *
 * <p>"같은 키 다른 내용(409) 하루 20회" 규칙은 409 가 DB 에 남지 않아 이번 단계에서 빠졌다 (13번 문서 10장 #5 남은 일).
 */
public final class EconomyAnomalyRules {

    private EconomyAnomalyRules() {
    }

    /** 규칙 코드 = {@code economy_anomalies.rule} CHECK 값 */
    public enum Rule {
        HOURLY_EXCESS("시간당 과다"),
        CAP_FAST_GAME("게임 한도 고속 도달"),
        CAP_FAST_FISH("낚시 한도 고속 도달"),
        FUNNEL_PAIR("몰아주기 (같은 두 계정)"),
        FUNNEL_NEW_ACCOUNT("몰아주기 (새 계정 수령)"),
        LEDGER_MISMATCH("원장 불일치"),
        DIRECT_WRITE("직접 쓰기 흔적"),
        CASINO_PROFIT("카지노 하루 순이익"),
        CASINO_RTP("카지노 RTP 7일");

        public final String label;

        Rule(String label) {
            this.label = label;
        }
    }

    /** 문턱 값 (기본안). 바꾸려면 여기 한 곳 */
    public record Thresholds(double hourlyP99Multiplier, long hourlyMinSamples,
                             long gameCap, Duration gameWindow, long fishCap, Duration fishWindow,
                             long funnelMinTrades, double funnelPriceRatio,
                             long newAccountDays, long newAccountTransfer,
                             long casinoDailyProfit, double casinoRtp, long casinoMinStake) {

        public static Thresholds defaults() {
            return new Thresholds(3.0, 20, 3000, Duration.ofMinutes(30), 1500, Duration.ofMinutes(20),
                    3, 3.0, 7, 5000, 20_000, 1.2, 1000);
        }
    }

    /** 원장 한 줄 (시각 · 받은 금액) */
    public record Event(Instant at, long amount) {
    }

    /**
     * 시간당 과다: 한 계정 1시간 수입 > 그 콘텐츠 p99 × 3. 표본(플레이어 · 1시간 칸)이 적으면 p99 가 의미 없어 판정하지 않는다.
     */
    public static boolean hourlyExcess(long hourAmount, Double contentP99, long samples, Thresholds t) {
        return contentP99 != null && contentP99 > 0 && samples >= t.hourlyMinSamples()
                && hourAmount > contentP99 * t.hourlyP99Multiplier();
    }

    /**
     * 받은 금액이 {@code cap} 에 닿은 가장 짧은 구간 길이 (연속한 원장 줄 묶음의 첫 줄 ~ 끝 줄). 못 닿으면 빈 값.
     * {@code events} 는 시각 순, 금액은 양수.
     */
    public static Optional<Duration> fastestFill(List<Event> events, long cap) {
        Duration best = null;
        long sum = 0;
        int lo = 0;
        for (int hi = 0; hi < events.size(); hi++) {
            sum += events.get(hi).amount();
            while (sum - events.get(lo).amount() >= cap && lo < hi) {
                sum -= events.get(lo).amount();
                lo++;
            }
            if (sum >= cap) {
                Duration d = Duration.between(events.get(lo).at(), events.get(hi).at());
                if (best == null || d.compareTo(best) < 0) {
                    best = d;
                }
            }
        }
        return Optional.ofNullable(best);
    }

    /** 한도 고속 도달: 하루 한도를 {@code window} 안에 채움 */
    public static boolean capFast(List<Event> events, long cap, Duration window) {
        return fastestFill(events, cap).filter(d -> d.compareTo(window) <= 0).isPresent();
    }

    /**
     * 몰아주기 (같은 두 계정): 7일 거래 3회 이상이고 평균 가격이 시세 중앙값의 3배 이상 또는 1/3 이하.
     * 시세는 품목 키가 원장에 없어 같은 종류(마켓 · 디자인) 7일 거래 가격 중앙값으로 잰다.
     */
    public static boolean funnelPair(long trades, double avgPrice, Double medianPrice, Thresholds t) {
        if (trades < t.funnelMinTrades() || medianPrice == null || medianPrice <= 0) {
            return false;
        }
        return avgPrice >= medianPrice * t.funnelPriceRatio() || avgPrice <= medianPrice / t.funnelPriceRatio();
    }

    /** 몰아주기 (새 계정): 생성 7일 안 계정이 받은 이동 합계 > 5,000 */
    public static boolean funnelNewAccount(Duration accountAge, long received, Thresholds t) {
        return accountAge.compareTo(Duration.ofDays(t.newAccountDays())) < 0 && received > t.newAccountTransfer();
    }

    /** 원장 불일치: coin_balance − Σ원장 ≠ 0 (1건이라도) */
    public static boolean ledgerMismatch(long gap) {
        return gap != 0;
    }

    /**
     * 직접 쓰기 흔적: 지난 스냅샷 뒤로 (잔액 − Σ원장) 차이가 바뀜 = 원장 없이 잔액만 바뀐 쓰기가 있었다.
     * 지난 스냅샷이 없으면(첫 계산) 비교할 수 없어 판정하지 않는다 (불일치 규칙이 대신 잡는다).
     */
    public static boolean directWrite(boolean hasPrevious, long previousGap, long gap) {
        return hasPrevious && previousGap != gap;
    }

    /** 카지노 하루 순이익 > 20,000 */
    public static boolean casinoProfit(long dayNet, Thresholds t) {
        return dayNet > t.casinoDailyProfit();
    }

    /** 카지노 7일 RTP(받은 돈 ÷ 건 돈) > 1.2. 건 돈이 적으면(1,000 미만) 운이라 보지 않는다 */
    public static boolean casinoRtp(long stake, long payout, Thresholds t) {
        return stake >= t.casinoMinStake() && (double) payout / stake > t.casinoRtp();
    }
}
