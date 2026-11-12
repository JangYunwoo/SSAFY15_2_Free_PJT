package com.ssafy.seoulisland.survival;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.economy.CoinLedger;
import com.ssafy.seoulisland.economy.CoinLegType;
import com.ssafy.seoulisland.economy.CoinReasonType;
import com.ssafy.seoulisland.economy.DailyGameRewardCap;
import com.ssafy.seoulisland.economy.IncomeSource;

/**
 * 배틀로얄 순위 코인 (13번 7장 "참가 &lt; 실력 · 기여"). 서버가 확정한 경기({@code BattleStore.finishedSnapshot}, status='finished')만 —
 * 중단(aborted) · 전원 이탈(all_left) · 관리자 종료 · 봇 연습은 여기 오지 않는다. 순위 · 처치는 서버 방 상태에서만 나온다.
 *
 * <ul>
 *   <li>경기 중 나감 · 잠수(30초 안에 피해도 처치도 없이 탈락) = 0 (경험치 규칙과 같음)</li>
 *   <li>참가 {@value #PARTICIPATION}냥 + 상위 절반 순위 코인 (1위 {@value #TOP_RANK}, 절반 경계까지 고르게 줄어듦) + 처치 기여 (처치당 {@value #PER_KILL}, 최대 {@value #KILL_CAP})</li>
 *   <li>참가자가 {@value #FULL_LOBBY}명보다 적으면 순위 코인을 인원 비례로 줄인다 (2명 방 = 50%)</li>
 *   <li>게임 보상 하루 한도 · 반복 감소(SURVIVAL)를 거친다. 경기 · 사람마다 멱등 행 {@code battle:{경기 id}} 하나 → 두 번 나가지 않는다.</li>
 * </ul>
 * {@code BATTLE_RANK_COINS=false} 면 지급하지 않는다 (예전 그대로).
 */
@Component
public class BattleRewards {
    static final String OPERATION_TYPE = "BATTLE_REWARD";
    static final int PARTICIPATION = 20, TOP_RANK = 100, PER_KILL = 10, KILL_CAP = 50, FULL_LOBBY = 4;

    private final JdbcClient db;
    private final CoinLedger ledger;
    private final DailyGameRewardCap cap;
    private final boolean enabled;

    public BattleRewards(JdbcClient db, CoinLedger ledger, DailyGameRewardCap cap, @Value("${app.battle.rank-coins:true}") boolean enabled) {
        this.db = db;
        this.ledger = ledger;
        this.cap = cap;
        this.enabled = enabled;
    }

    /** 한 사람의 경기 보상 (하루 한도 · 반복 감소 전). participants = 경기 참가자 수 (경험치 규칙과 같은 기준). */
    static long coins(BattleStore.Row p, int participants) {
        if (p.left()) return 0;
        if (p.survived() < BattleXp.MIN_ACTIVE_SECONDS && p.damage() <= 0 && p.kills() == 0) return 0;
        int half = Math.max(1, participants / 2);
        long rank = 0;
        if (participants >= 2 && p.placement() >= 1 && p.placement() <= half) {
            rank = Math.round(TOP_RANK * (half - p.placement() + 1) / (double) half);
            rank = rank * Math.min(participants, FULL_LOBBY) / FULL_LOBBY;
        }
        return PARTICIPATION + rank + Math.min(KILL_CAP, (long) Math.max(0, p.kills()) * PER_KILL);
    }

    /** 실제 지급 몫: 에이전트끼리 가상 경기(half)는 절반 */
    static long payout(BattleStore.Row p, int participants, boolean half) {
        long amount = coins(p, participants);
        return half ? amount / 2 : amount;
    }

    /** 확정된 경기의 냥 지급. {@code finishedSnapshot} 트랜잭션 안 (경기 행을 잠근 뒤)에서만 부른다. */
    @Transactional(propagation = Propagation.MANDATORY)
    public void pay(UUID matchId, List<BattleStore.Row> rows) {
        pay(matchId, rows, false);
    }

    /** half = 에이전트끼리 가상 경기 (절반) */
    @Transactional(propagation = Propagation.MANDATORY)
    public void pay(UUID matchId, List<BattleStore.Row> rows, boolean half) {
        if (!enabled || rows.isEmpty()) return;
        Instant now = Instant.now();
        int participants = rows.size();
        // 같은 순서로 잠가 동시에 끝난 두 경기가 서로 기다리지 않게. 봇 · 손님 번호는 players 에 없다
        for (BattleStore.Row p : rows.stream().sorted(Comparator.comparing(r -> r.playerId().toString())).toList()) {
            long amount = payout(p, participants, half);
            if (amount <= 0) continue;
            if (db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(p.playerId()).query(UUID.class).optional().isEmpty()) continue;
            UUID op = UUID.randomUUID();
            int opened = db.sql("""
                    INSERT INTO business_operations(id, actor_player_id, operation_type, idempotency_key, request_hash, status, created_at)
                    VALUES (?, ?, ?, ?, ?, 'COMMITTED', ?) ON CONFLICT DO NOTHING
                    """).params(op, p.playerId(), OPERATION_TYPE, "battle:" + matchId, "0".repeat(64), Timestamp.from(now)).update();
            if (opened == 0) continue;
            long granted = cap.clamp(p.playerId(), IncomeSource.SURVIVAL, amount, now);
            if (granted > 0) ledger.credit(p.playerId(), granted, CoinReasonType.GAME_REWARD, matchId, op, CoinLegType.PRIMARY);
        }
    }
}
