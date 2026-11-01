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
 * 같은 콘텐츠 연속 반복 피로도 (2번작업 4단계). 수입 원장은 {@code income_events}.
 *
 * <p>오늘(한국시간 오전 5시 기준) 마지막 수입부터 거꾸로 같은 콘텐츠가 몇 번 이어졌는지 센다.
 * 처음 {@code freeRuns} 번은 제값, 그 뒤 한 번마다 {@code stepBps} 씩 줄고 {@code floorBps} 아래로는 안 내려간다.
 * 다른 콘텐츠로 한 번이라도 벌면 연속이 끊겨 다시 제값이다 — 시간 대기가 아니라 다른 콘텐츠로 회복한다.
 * 피로도 대상이 아닌 수입원(낚시 · 농사 판매 · 배달)도 기록은 남겨 연속을 끊는다.
 *
 * <p>코인만 줄인다: 경험치 · 기록 · 순위는 각 콘텐츠가 따로 그대로 남긴다.
 * 호출자는 같은 트랜잭션에서 그 플레이어의 players 행을 먼저 잠가야 한다 (동시 보상이 같은 연속을 두 번 읽지 않게).
 */
@Component
public class IncomeFatigue {
    public static final int FULL_BPS = 10_000;

    private final JdbcClient db;
    private final boolean enabled;
    private final int freeRuns;
    private final int stepBps;
    private final int floorBps;

    public IncomeFatigue(JdbcClient db,
            @Value("${app.income.fatigue.enabled:true}") boolean enabled,
            @Value("${app.income.fatigue.free-runs:5}") int freeRuns,
            @Value("${app.income.fatigue.step-bps:800}") int stepBps,
            @Value("${app.income.fatigue.floor-bps:5000}") int floorBps) {
        this.db = db; this.enabled = enabled; this.freeRuns = freeRuns; this.stepBps = stepBps; this.floorBps = floorBps;
    }

    /** 연속 횟수(이번 판 전까지 같은 콘텐츠가 이어진 수) → 지급 비율(bps). DB 없이 계산되는 규칙. */
    public static int bpsForStreak(int streak, int freeRuns, int stepBps, int floorBps) {
        if (streak < freeRuns) return FULL_BPS;
        return Math.max(floorBps, FULL_BPS - stepBps * (streak - freeRuns + 1));
    }

    /** 이번 수입에 적용할 지급 비율. 피로도 대상이 아니면 항상 100%. */
    public int bps(UUID playerId, IncomeSource source, Instant now) {
        if (!enabled || source == null || !source.fatigue) return FULL_BPS;
        return bpsForStreak(streak(playerId, source, now), freeRuns, stepBps, floorBps);
    }

    /** 오늘 마지막 수입부터 같은 콘텐츠가 몇 번 이어졌는지. */
    public int streak(UUID playerId, IncomeSource source, Instant now) {
        List<String> recent = db.sql("""
                SELECT content_key FROM income_events
                WHERE player_id=? AND created_at >= ? AND created_at <= ?
                ORDER BY created_at DESC, id DESC LIMIT 40
                """).params(playerId, Timestamp.from(QuestService.periodStart(now)), Timestamp.from(now))
                .query(String.class).list();
        int n = 0;
        for (String key : recent) {
            if (!key.equals(source.name())) break;
            n++;
        }
        return n;
    }

    public static long applyBps(long amount, int bps) {
        return amount <= 0 ? 0 : Math.multiplyExact(amount, (long) bps) / FULL_BPS;
    }

    /** 수입 한 건 기록. base = 피로도 · 한도 전 금액, paid = 실제 지급액. */
    public void record(UUID playerId, IncomeSource source, long base, long paid, int bps, Instant now) {
        record(playerId, source, base, paid, bps, now, true);
    }

    /**
     * 수입 한 건 기록. {@code activityDay=false} 면 5막 활동일은 남기지 않는다 — 플레이 없이 예약 작업이 주는 돈
     * (게임 시즌 정산 등)이 "그날 플레이함"으로 세지지 않게.
     */
    public void record(UUID playerId, IncomeSource source, long base, long paid, int bps, Instant now, boolean activityDay) {
        if (source == null || base <= 0) return;
        db.sql("""
                INSERT INTO income_events(id,player_id,content_key,base_amount,paid_amount,fatigue_bps,created_at)
                VALUES(?,?,?,?,?,?,?)
                """).params(UUID.randomUUID(), playerId, source.name(), base, Math.max(0, Math.min(base, paid)), bps, Timestamp.from(now))
                .update();
        if (!activityDay) return;
        // 5막 활동일: 서버가 검증한 수입 한 건 = 그날 플레이한 것 (한국시간 날짜)
        db.sql("""
                INSERT INTO player_activity_days(player_id,activity_day,first_source)
                VALUES(?,(CAST(? AS timestamptz) AT TIME ZONE 'Asia/Seoul')::date,'INCOME') ON CONFLICT DO NOTHING
                """).params(playerId, Timestamp.from(now)).update();
    }

    /** 하루 한도가 따로 없는 수입원: 피로도만 적용하고 기록한 뒤 줄 금액을 돌려준다. */
    public long apply(UUID playerId, IncomeSource source, long reward, Instant now) {
        if (reward <= 0) return 0;
        int bps = bps(playerId, source, now);
        long paid = applyBps(reward, bps);
        record(playerId, source, reward, paid, bps, now);
        return paid;
    }
}
