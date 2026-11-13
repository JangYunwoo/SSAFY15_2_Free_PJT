package com.ssafy.seoulisland.fishing;

import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;

/** 이전 클라이언트의 장비 API 호환 응답과 찌 회수만 제공한다. 내구도·수리·고갈 제한은 사용하지 않는다. */
@Service
public class FishingRodService {
    private final JdbcClient db;
    public FishingRodService(JdbcClient db) { this.db = db; }

    private UUID lock(PlayerPrincipal me) {
        return db.sql("SELECT id FROM players WHERE id=? AND account_id=? FOR UPDATE")
                .params(me.playerId(), me.accountId()).query(UUID.class).optional()
                .orElseThrow(() -> new ApiProblem(401, "AUTH_REQUIRED", "다시 로그인해 주세요."));
    }

    private Map<String, Object> disabledState() {
        // 배포 전 열린 화면과 기존 에이전트도 고갈·수리 대기·과거 단속에 막히지 않는다.
        return Map.ofEntries(Map.entry("enabled", false), Map.entry("durability", 60), Map.entry("maxDurability", 60),
                Map.entry("repairing", false), Map.entry("remainingMs", 0L), Map.entry("repairDurationMs", 0),
                Map.entry("repairCost", 0), Map.entry("restrictionLevel", 0), Map.entry("restrictionRemainingMs", 0L),
                Map.entry("depletedAttempts", 0));
    }

    @Transactional
    public Map<String, Object> state(PlayerPrincipal me) { lock(me); return disabledState(); }

    /** 수리 API는 이전 화면 호환용으로만 남기고 작업·비용·대기 시간을 만들지 않는다. */
    @Transactional
    public Map<String, Object> startRepair(PlayerPrincipal me) { return state(me); }

    @Transactional
    public Map<String, Object> finishRepair(PlayerPrincipal me, UUID repairId) { return state(me); }

    @Transactional
    public Map<String, Object> cancelCast(PlayerPrincipal me, UUID castId) {
        UUID player = lock(me);
        db.sql("UPDATE sea_fish_catches SET status='VOID' WHERE id=? AND player_id=? AND status='CASTING'")
                .params(castId, player).update();
        return disabledState();
    }
}
