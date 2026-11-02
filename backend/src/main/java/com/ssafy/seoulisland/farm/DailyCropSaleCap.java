package com.ssafy.seoulisland.farm;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

import com.ssafy.seoulisland.economy.CoinReasonType;
import com.ssafy.seoulisland.economy.DailyActiveIncomeSoftCap;
import com.ssafy.seoulisland.mvp.QuestService;

/**
 * 작물 판매(FARM_CROP_SELL) 하루 한도 (13번 10장 #4 · 정할 것 #2). 텃밭 상점과 농부의마켓 청과 · 채소 부스가 같은 한도를 나눠 쓴다.
 * 오늘(한국시간 오전 5시 기준) 작물로 받은 냥이 {@code daily}(기본 2,000) 를 넘으면 그 위로는 50% 만 준다. 작물은 그대로 팔린다.
 *
 * <p><b>기본 꺼짐</b> ({@code FARM_SALE_DAILY_CAP=false}): 농사 값은 고나현 담당이라 합의 뒤 켠다. 꺼져 있으면 예전 그대로 제값.
 * 합계는 원장 합계라 새 테이블이 없고, 호출자는 같은 트랜잭션에서 그 플레이어의 {@code players} 행을 먼저 {@code FOR UPDATE} 로 잠근다.
 */
@Component
public class DailyCropSaleCap {

    /** 한도를 넘은 부분에 주는 비율 (5000 = 50%, 고나현 협의값 — 하루 전체 소프트캡 비율과 따로). */
    public static final int OVER_BPS = 5_000;

    private final JdbcClient db;
    private final boolean enabled;
    private final long cap;

    public DailyCropSaleCap(JdbcClient db, @Value("${app.farm.sale-cap.enabled:false}") boolean enabled,
            @Value("${app.farm.sale-cap.daily:2000}") long cap) {
        if (cap < 0) throw new IllegalArgumentException("farm.sale-cap.daily 는 0 이상: " + cap);
        this.db = db;
        this.enabled = enabled;
        this.cap = cap;
    }

    public boolean enabled() {
        return enabled;
    }

    public long cap() {
        return cap;
    }

    /** 오늘(오전 5시 기준) 작물 판매로 받은 냥 합계. */
    public long soldToday(UUID player, Instant now) {
        return db.sql("""
                SELECT COALESCE(SUM(amount), 0) FROM coin_transactions
                WHERE player_id = ? AND reason_type = ? AND created_at >= ?
                """).params(player, CoinReasonType.FARM_CROP_SELL.name(), Timestamp.from(QuestService.periodStart(now)))
                .query(Long.class).single();
    }

    /** 이번 판매로 줄 냥 (0 이상 · amount 이하). 꺼져 있으면 amount 그대로. */
    public long apply(UUID player, long amount, Instant now) {
        if (amount <= 0) return 0;
        if (!enabled) return amount;
        return DailyActiveIncomeSoftCap.soft(amount, soldToday(player, now), cap, OVER_BPS);
    }
}
