package com.ssafy.seoulisland.economy;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

import com.ssafy.seoulisland.mvp.QuestService;

/**
 * 하루 전체 활동 수입 소프트캡 (13번 10장 #4 · 정할 것 #3). 오늘(한국시간 오전 5시 기준) 플레이로 받은 활동 수입 합계가
 * {@code threshold}(기본 6,000냥)을 넘으면 그 위로는 {@code overBps}(기본 30%, 10장 #10 시뮬 게이트에서 50% → 30%) 만 준다. 콘텐츠별 한도(게임 3,000 · 낚시 2,000 · 부탁 800 · 농사)를
 * 다 돌아 하루 7,000~12,000 을 찍는 집중 플레이의 꼬리만 깎는다.
 *
 * <p>센다: {@link #REASONS} (게임 보상 · 생선 판매 · 작물 판매 · 의뢰/부탁 보상) 원장 합계. 빼는 것: 일회성(스토리 · 도감),
 * {@code SEASON_REWARD}(시즌 · 이벤트, 28일 상한이 따로 있음), 사업 정산, 마켓 이동, 카지노 · 복권, 관리자 지급.
 * 합계는 원장에 적힌 실제 지급액이라 새 테이블이 없다. 금액은 서버 규칙이 정한 값만 들어온다 (화면이 보낸 금액은 쓰지 않음).
 *
 * <p>{@code DAILY_ACTIVE_SOFT_CAP=false} 면 그대로 준다 (롤백). 호출자는 같은 트랜잭션에서 그 플레이어의 {@code players} 행을
 * 먼저 {@code FOR UPDATE} 로 잠가야 한다 — 다른 판 · 다른 판매가 동시에 와도 합계를 한 줄로 읽어 한도를 함께 넘지 않는다.
 */
@Component
public class DailyActiveIncomeSoftCap {

    /** 활동 수입으로 세는 원장 사유. */
    public static final List<CoinReasonType> REASONS = List.of(CoinReasonType.GAME_REWARD, CoinReasonType.FISH_SALE,
            CoinReasonType.FARM_CROP_SELL, CoinReasonType.QUEST_REWARD);
    /** 기준을 넘은 부분에 주는 비율 기본값 (3000 = 30%). {@code DAILY_ACTIVE_SOFT_CAP_OVER_BPS} 로 바꾼다. */
    public static final int DEFAULT_OVER_BPS = 3_000;

    private final JdbcClient db;
    private final boolean enabled;
    private final long threshold;
    private final int overBps;

    public DailyActiveIncomeSoftCap(JdbcClient db,
            @Value("${app.economy.daily-active-soft-cap.enabled:false}") boolean enabled,
            @Value("${app.economy.daily-active-soft-cap.threshold:6000}") long threshold,
            @Value("${app.economy.daily-active-soft-cap.over-bps:3000}") int overBps) {
        if (threshold < 0) throw new IllegalArgumentException("daily-active-soft-cap.threshold 는 0 이상: " + threshold);
        if (overBps < 0 || overBps > IncomeFatigue.FULL_BPS)
            throw new IllegalArgumentException("daily-active-soft-cap.over-bps 는 0~10000: " + overBps);
        this.db = db;
        this.enabled = enabled;
        this.threshold = threshold;
        this.overBps = overBps;
    }

    public boolean enabled() {
        return enabled;
    }

    public long threshold() {
        return threshold;
    }

    public int overBps() {
        return overBps;
    }

    /** 오늘(오전 5시 기준) 받은 활동 수입 합계. */
    public long earnedToday(UUID player, Instant now) {
        return db.sql("""
                SELECT COALESCE(SUM(amount), 0) FROM coin_transactions
                WHERE player_id = :p AND reason_type IN (:reasons) AND created_at >= :since
                """).param("p", player).param("reasons", REASONS.stream().map(Enum::name).toList())
                .param("since", Timestamp.from(QuestService.periodStart(now))).query(Long.class).single();
    }

    /** 이번 지급액 (0 이상 · amount 이하). 꺼져 있으면 amount 그대로. */
    public long apply(UUID player, long amount, Instant now) {
        if (amount <= 0) return 0;
        if (!enabled) return amount;
        return soft(amount, earnedToday(player, now), threshold, overBps);
    }

    /**
     * 소프트캡 식: 기준까지 남은 만큼은 제값, 넘는 부분은 overBps (내림). used 는 오늘 이미 받은 합계.
     * 예) 기준 6,000 · 받은 5,900 · 이번 200 · 30% → 100 + 30 = 130. 작물 하루 한도({@link com.ssafy.seoulisland.farm.DailyCropSaleCap})도 이 식을 쓴다.
     */
    public static long soft(long amount, long used, long threshold, int overBps) {
        if (amount <= 0) return 0;
        long under = Math.min(amount, Math.max(0, threshold - used));
        return under + Math.multiplyExact(amount - under, (long) overBps) / IncomeFatigue.FULL_BPS;
    }
}
