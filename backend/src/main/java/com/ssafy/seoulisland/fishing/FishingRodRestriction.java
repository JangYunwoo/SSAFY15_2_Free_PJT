package com.ssafy.seoulisland.fishing;

import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;

/** 내구도 0 안내 후 10초 안에 추가 5회 시도했을 때만 단속한다. 속도·성공률 감시와는 별개다. */
@Service
public class FishingRodRestriction {
    private static final Logger log = LoggerFactory.getLogger(FishingRodRestriction.class);
    static final int REPEAT_LIMIT = 5;
    private final JdbcClient db;

    private final FishingRodService rods;
    public FishingRodRestriction(JdbcClient db, FishingRodService rods) { this.db = db; this.rods = rods; }

    public record Denial(boolean restricted) {
        ApiProblem problem() {
            return restricted ? new ApiProblem(429,"FISH_ROD_RESTRICTED","내구도가 없는 상태에서 반복 시도해 낚시가 잠시 제한됐어요. 수리는 할 수 있어요.")
                    : new ApiProblem(409,"FISH_ROD_WORN","낚싯대 내구도가 없어요. 무료로 수리해 주세요. 안내 후에도 반복 시도하면 낚시가 제한돼요.");
        }
    }

    /**
     * 거절된 cast의 롤백으로 경고·단속 기록까지 사라지지 않게 따로 커밋한다.
     * 호출자는 이 호출 전에 players 행을 잠그지 않는다. 거절 예외는 반환 후 호출자가 던진다.
     */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public Denial attempt(PlayerPrincipal me, String key) {
        if (key == null || !key.matches("[A-Za-z0-9_.:-]{1,100}"))
            throw new ApiProblem(400,"INVALID_IDEMPOTENCY_KEY","요청을 다시 확인해 주세요.");
        UUID player = db.sql("SELECT id FROM players WHERE id=? AND account_id=? FOR UPDATE")
                .params(me.playerId(),me.accountId()).query(UUID.class).optional()
                .orElseThrow(() -> new ApiProblem(401,"AUTH_REQUIRED","다시 로그인해 주세요."));
        db.sql("INSERT INTO player_fishing_rods(player_id) VALUES(?) ON CONFLICT DO NOTHING").param(player).update();
        // 에이전트 낚싯대는 닳지 않는다: 예전에 닳은 · 제한된 낚싯대도 여기서 최대로 (고갈 경고 · 단속으로 이어지지 않게)
        if (rods.agent(player)) FishingRodService.restoreAgentRod(db, player);
        record State(int durability, boolean repairing, boolean restricted, boolean windowOpen, int attempts, int level, boolean recent) {}
        State state = db.sql("""
                SELECT durability, repair_ready_at IS NOT NULL, COALESCE(restricted_until>now(),false),
                       COALESCE(depleted_warning_at>now()-interval '10 seconds',false), depleted_attempts,
                       restriction_level, COALESCE(last_restricted_at>now()-interval '24 hours',false)
                  FROM player_fishing_rods WHERE player_id=?
                """).param(player).query((rs,i)->new State(rs.getInt(1),rs.getBoolean(2),rs.getBoolean(3),rs.getBoolean(4),rs.getInt(5),rs.getInt(6),rs.getBoolean(7))).single();
        // 제한 중 요청은 시간을 늘리거나 단계를 올리지 않는다. 수리도 시도 횟수로 세지 않는다.
        if (state.restricted()) return new Denial(true);
        db.sql("DELETE FROM fishing_rod_attempt_receipts WHERE player_id=? AND created_at<now()-interval '24 hours'").param(player).update();
        boolean fresh = db.sql("INSERT INTO fishing_rod_attempt_receipts(player_id,request_key) VALUES(?,?) ON CONFLICT DO NOTHING")
                .params(player,key).update() == 1;
        if (state.durability() >= FishingRodService.COST || state.repairing()) return null;
        if (!fresh) return new Denial(false);
        if (!state.windowOpen()) {
            db.sql("UPDATE player_fishing_rods SET depleted_warning_at=now(),depleted_attempts=0 WHERE player_id=?").param(player).update();
            return new Denial(false);
        }
        int attempts = state.attempts()+1;
        if (attempts < REPEAT_LIMIT) {
            db.sql("UPDATE player_fishing_rods SET depleted_attempts=? WHERE player_id=?").params(attempts,player).update();
            return new Denial(false);
        }
        int level = state.recent() ? Math.min(3,state.level()+1) : 1;
        int seconds = switch(level) { case 1 -> 30; case 2 -> 300; default -> 1800; };
        db.sql("""
                UPDATE player_fishing_rods SET restriction_level=?,last_restricted_at=now(),
                       restricted_until=now()+make_interval(secs=>?),depleted_warning_at=NULL,depleted_attempts=0
                 WHERE player_id=?
                """).params(level,seconds,player).update();
        log.info("fishing rod restriction player={} level={} seconds={}",player,level,seconds);
        return new Denial(true);
    }
}
