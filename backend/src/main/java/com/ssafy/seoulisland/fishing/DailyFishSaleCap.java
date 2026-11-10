package com.ssafy.seoulisland.fishing;

import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.ToLongFunction;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

import com.ssafy.seoulisland.economy.CoinReasonType;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.QuestService;

/**
 * 바다 생선 판매(FISH_SALE) 하루 한도. 노량진 매입상과 농부의마켓 건어물 부스가 같은 한도를 나눠 쓴다.
 *
 * <p>바다낚시는 서버가 릴 실력을 확인하지 못해, 한도가 없으면 잡고 팔기만 반복해 냥을 끝없이 찍어 낼 수 있다
 * (게임 보상 한도 {@link com.ssafy.seoulisland.economy.DailyGameRewardCap} 밖이라 미니게임보다 몇 배 빨랐다).
 * 하루는 일일 퀘스트와 같은 경계(한국시간 오전 5시)로 센다.
 *
 * <p>남은 한도가 조금이라도 있으면 그 생선은 제값에 산다 — 마지막 한 마리만큼 한도를 넘을 수 있다 (참돔 한 마리 ≈ 300냥).
 * 한도가 차서 못 판 생선은 가방에 그대로 남고 다음 날 팔 수 있다.
 *
 * <p>호출자는 같은 트랜잭션에서 그 플레이어의 players 행을 먼저 잠가야 한다 (FOR UPDATE).
 *
 * <p><b>기본 꺼짐</b> (2026-11-04, {@code FISH_SALE_DAILY_CAP_ENABLED=false}): 하루 몇 마리만 팔아도 한도가 차서 판매 제한을 없앴다.
 * 꺼져 있으면 모든 생선을 제값에 사고, 화면에는 한도 문구를 띄우지 않는다 ({@code enabled=false}). 하루 활동 수입 소프트캡은 그대로.
 */
@Component
public class DailyFishSaleCap {

    public static final String LIMIT_CODE = "FISH_SALE_DAILY_LIMIT";

    private final JdbcClient db;
    private final long cap;
    private final boolean enabled;

    @Autowired
    public DailyFishSaleCap(JdbcClient db, @Value("${app.fishing.daily-sale-cap:2000}") long cap,
            @Value("${app.fishing.daily-sale-cap-enabled:false}") boolean enabled) {
        this.db = db;
        this.cap = cap;
        this.enabled = enabled;
    }

    /** 한도를 켠 채로 (테스트 · 다시 켤 때) */
    public DailyFishSaleCap(JdbcClient db, long cap) {
        this(db, cap, true);
    }

    public boolean enabled() {
        return enabled;
    }

    public long cap() {
        return cap;
    }

    /** 오늘(오전 5시 기준) 이미 판 생선 값 합계 */
    public long soldToday(UUID playerId, Instant now) {
        return db.sql("""
                SELECT COALESCE(SUM(amount), 0) FROM coin_transactions
                WHERE player_id=? AND reason_type=? AND created_at >= ?
                """).params(playerId, CoinReasonType.FISH_SALE.name(), Timestamp.from(QuestService.periodStart(now)))
                .query(Long.class).single();
    }

    /** 순서대로 오늘 남은 한도 안에서 살 생선만 고른다. 고르기 전에 남은 한도가 0보다 크면 그 생선은 산다. */
    public <T> List<T> take(List<T> fish, ToLongFunction<T> price, long sold) {
        if (!enabled) return List.copyOf(fish);
        List<T> out = new ArrayList<>();
        long total = sold;
        for (T f : fish) {
            if (total >= cap) break;
            out.add(f);
            total = Math.addExact(total, price.applyAsLong(f));
        }
        return out;
    }

    /** 화면용: { cap, sold, remaining, resetAt } */
    public Map<String, Object> view(long sold, Instant now) {
        return Map.of("enabled", enabled, "cap", cap, "sold", sold, "remaining", Math.max(0, cap - sold),
                "resetAt", QuestService.periodStart(now).plus(Duration.ofDays(1)).toString());
    }

    public ApiProblem limitReached(long sold, Instant now) {
        return new ApiProblem(409, LIMIT_CODE, "오늘은 생선을 더 사들일 수 없어요. 내일 오전 5시에 다시 와 주세요.", view(sold, now));
    }
}
