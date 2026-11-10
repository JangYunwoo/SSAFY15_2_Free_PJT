package com.ssafy.seoulisland.economy;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

import com.ssafy.seoulisland.mvp.QuestService;

/**
 * 게임 보상(GAME_REWARD) 하루 한도. 카트 · 도로 레이스 · 랭킹전 방 · 협동 공사가 같은 한도를 나눠 쓴다.
 *
 * <p>하루는 일일 퀘스트와 같은 경계(한국시간 오전 5시, {@link QuestService#periodStart})로 센다.
 * 오늘 받은 GAME_REWARD 원장 합계를 보고 새 보상을 남은 만큼으로 줄인다 (한도를 다 채웠으면 0).
 * 결과를 조작하지 못해도 정상 경기를 끝없이 반복해 코인을 찍어 내는 것을 막는 마지막 울타리다.
 *
 * <p>호출자는 같은 트랜잭션에서 그 플레이어의 players 행을 먼저 잠가야 한다 (FOR UPDATE).
 * 그래야 같은 사람의 동시 보상이 한 줄로 서서 합계와 지급이 어긋나지 않는다.
 */
@Component
public class DailyGameRewardCap {

    private final JdbcClient db;
    private final long cap;
    private final IncomeFatigue fatigue;
    private final DailyActiveIncomeSoftCap softCap;

    public DailyGameRewardCap(JdbcClient db, @Value("${app.game-reward.daily-cap:3000}") long cap, IncomeFatigue fatigue,
            DailyActiveIncomeSoftCap softCap) {
        this.db = db;
        this.cap = cap;
        this.fatigue = fatigue;
        this.softCap = softCap;
    }

    /** 이 시각이 속한 게임 하루 (한국시간 오전 5시에 바뀜). 맛보기 하루 1판도 이 날짜로 센다. */
    public static LocalDate dayOf(Instant now) {
        return QuestService.periodStart(now).atZone(ZoneId.of("Asia/Seoul")).toLocalDate();
    }

    public long cap() {
        return cap;
    }

    /** 오늘(오전 5시 기준) 이미 받은 게임 보상 합계 */
    public long earnedToday(UUID playerId, Instant now) {
        return db.sql("""
                SELECT COALESCE(SUM(amount), 0) FROM coin_transactions
                WHERE player_id=? AND reason_type=? AND created_at >= ?
                """).params(playerId, CoinReasonType.GAME_REWARD.name(), Timestamp.from(QuestService.periodStart(now)))
                .query(Long.class).single();
    }

    /**
     * 새 보상을 오늘 남은 한도로 줄이고, 하루 전체 활동 수입 소프트캡({@link DailyActiveIncomeSoftCap}, 6,000 넘으면 50%)까지 거친 값
     * (0 이상 · 칭호 보너스를 더한 reward 이하). 콘텐츠를 모르는 옛 경로용 — 피로도 · 수입 원장 없음.
     */
    public long clamp(UUID playerId, long reward, Instant now) {
        return cap(playerId, DevelopmentIncomeBonus.apply(db, playerId, CoinReasonType.GAME_REWARD, reward), now);
    }

    private long cap(UUID playerId, long reward, Instant now) {
        if (reward <= 0) return 0;
        long left = Math.max(0, cap - earnedToday(playerId, now));
        return softCap.apply(playerId, Math.min(reward, left), now);
    }

    /**
     * 공통 보상 훅: 개발 칭호 보너스 → 반복 피로도 → 오늘 남은 한도 → 하루 전체 소프트캡 순으로 계산한다.
     * 수입 원장의 기준은 보너스를 포함하며, 실제 지급액은 기존 한도를 넘지 않는다.
     */
    public long clamp(UUID playerId, IncomeSource source, long reward, Instant now) {
        if (reward <= 0) return 0;
        reward = DevelopmentIncomeBonus.apply(db, playerId, CoinReasonType.GAME_REWARD, reward);
        int bps = fatigue.bps(playerId, source, now);
        long paid = cap(playerId, IncomeFatigue.applyBps(reward, bps), now);
        fatigue.record(playerId, source, reward, paid, bps, now);
        return paid;
    }
}
