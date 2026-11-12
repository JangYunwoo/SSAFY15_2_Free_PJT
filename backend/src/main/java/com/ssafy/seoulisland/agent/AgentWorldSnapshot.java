package com.ssafy.seoulisland.agent;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 판단 입력용 버전 있는 세계 상태 스냅샷 (WorldState v2, docs/agents/core-contract.md "통합 월드 상태")과 실행 직전 서버 재검사.
 *
 * <p>기존 {@link AgentWorldState} 가 읽는 원장 사실 · 실행기 상태 · 이벤트를 판단에 쓰기 좋은 칸(identity · presence · economy ·
 * appearance · social · content · goals · runtime)으로 다시 묶는다. 칸마다 {@code trust} 로 출처를 밝힌다:
 * {@code fact}(서버 원장) · {@code observation}(실행기가 본 것, {@code expiresAt} 이 지나면 믿지 않는다). LLM 이 만든 해석은 넣지 않는다.
 */
@Service
public class AgentWorldSnapshot {

    public static final String SCHEMA = "world-state-v2";
    /** 실행기 관측(위치 · 상태)을 믿는 시간 */
    static final Duration OBSERVATION_TTL = Duration.ofMinutes(3);

    private final JdbcClient db;
    private final AgentAccounts accounts;
    private final AgentWorldState world;
    private final AgentLeases leases;
    private final AgentAiGate gate;
    private Clock clock = Clock.systemUTC();

    public AgentWorldSnapshot(JdbcClient db, AgentAccounts accounts, AgentWorldState world, AgentLeases leases, AgentAiGate gate) {
        this.db = db;
        this.accounts = accounts;
        this.world = world;
        this.leases = leases;
        this.gate = gate;
    }

    void clock(Clock clock) {
        this.clock = clock;
    }

    /**
     * 실행 직전 검사 요청. ledgerVersion 은 판단에 쓴 스냅샷의 sourceVersions.ledger.
     * propertyId(필지 parcel UUID, 선택 · 5단계): 집 구매면 서버가 실제 매물(주거용 · 판매 중 · 소유자 · 지금 가격 · 잔액)을 다시 보고,
     * cost 가 지금 가격과 다르면 BLOCKED PRICE_CHANGED. 결제는 구매 API 가 다시 최종 검사한다.
     */
    /** fishIds: 운영 판매 단계에서 팔려는 물고기 (서버가 허용 범위 · 소유를 다시 본다) */
    public record PrecheckRequest(String activity, Long ledgerVersion, Integer cost, String dedupeKey, Long fencingToken, String propertyId,
            java.util.List<String> fishIds) {
        public PrecheckRequest(String activity, Long ledgerVersion, Integer cost, String dedupeKey, Long fencingToken) {
            this(activity, ledgerVersion, cost, dedupeKey, fencingToken, null, null);
        }

        public PrecheckRequest(String activity, Long ledgerVersion, Integer cost, String dedupeKey, Long fencingToken, String propertyId) {
            this(activity, ledgerVersion, cost, dedupeKey, fencingToken, propertyId, null);
        }
    }

    /** 운영 단계별 허가 (없거나 꺼져 있으면 precheck 는 예전 그대로) */
    private AgentAiCitizenProdRun prodRun;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void prodRun(AgentAiCitizenProdRun prodRun) {
        this.prodRun = prodRun;
    }

    // ---------- 스냅샷 ----------

    public Map<String, Object> snapshot(UUID playerId) {
        return build(playerId, world.worldState(playerId));
    }

    public Map<String, Object> adminSnapshot(UUID playerId) {
        return build(playerId, world.adminWorldState(playerId));
    }

    @SuppressWarnings("unchecked")
    Map<String, Object> build(UUID playerId, Map<String, Object> ws) {
        Instant now = clock.instant();
        Map<String, Object> facts = map(ws.get("facts"));
        Map<String, Object> runner = map(ws.get("runner"));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("schema", SCHEMA);
        out.put("version", ws.get("version"));
        out.put("observedAt", ws.get("at"));
        Map<String, Object> versions = new LinkedHashMap<>();
        versions.put("ledger", ws.get("ledgerVersion"));
        versions.put("runner", ws.get("runnerVersion"));
        out.put("sourceVersions", versions);

        Map<String, Object> identity = new LinkedHashMap<>();
        identity.put("trust", "fact");
        identity.put("playerId", playerId);
        identity.put("nickname", safe(() -> db.sql("SELECT nickname FROM players WHERE id=?").param(playerId).query(String.class)
                .optional().orElse(null)));
        identity.put("locale", runner.get("locale"));
        out.put("identity", identity);

        out.put("presence", presence(playerId, runner, now));

        Map<String, Object> economy = new LinkedHashMap<>();
        economy.put("trust", "fact");
        economy.put("coins", map(facts.get("money")).get("coins"));
        economy.put("debt", facts.get("debt"));
        Map<String, Object> assets = map(facts.get("assets"));
        economy.put("homes", assets.get("homes"));
        // homes 는 부동산 전체(텃밭 · 가게 · 차고 포함). 사는 집(HOME · APARTMENT · OFFICETEL)만 따로 센다
        // (AI 시민 3B 관찰: 텃밭 하나로 "집 마련 목표 달성" 으로 읽혔다)
        economy.put("residentialHomes", assets.get("residentialHomes")); // 원장 사실 (AgentWorldState assets)
        economy.put("vehicles", assets.get("vehicles"));
        economy.put("ownedHomeIds", safe(() -> db.sql("""
                SELECT id::text FROM owned_assets WHERE owner_player_id=? AND asset_type='PROPERTY' AND lifecycle_status='ACTIVE' ORDER BY id LIMIT 20
                """).param(playerId).query(String.class).list()));
        economy.put("ownedVehicleIds", safe(() -> db.sql("SELECT model_code FROM player_vehicle_models WHERE player_id=? ORDER BY 1 LIMIT 20")
                .param(playerId).query(String.class).list()));
        out.put("economy", economy);

        Map<String, Object> appearance = new LinkedHashMap<>();
        appearance.put("trust", "fact");
        appearance.put("equippedSlots", assets.get("equippedSlots"));
        appearance.put("ownedOutfits", assets.get("cosmetics"));
        appearance.put("furniture", assets.get("furniture"));
        out.put("appearance", appearance);

        Map<String, Object> social = new LinkedHashMap<>();
        social.put("trust", "fact");
        social.put("friends", facts.get("friends"));
        social.put("activePlans", safe(() -> db.sql("""
                SELECT count(*) FROM agent_social_plan_members m JOIN agent_social_plans p ON p.id=m.plan_id
                WHERE m.player_id=? AND m.response='ACCEPTED' AND p.status IN ('ACCEPTED','MEETING','ACTIVE')
                """).param(playerId).query(Long.class).single()));
        social.put("pendingInvites", safe(() -> db.sql("""
                SELECT count(*) FROM agent_social_plan_members m JOIN agent_social_plans p ON p.id=m.plan_id
                WHERE m.player_id=? AND m.response='PENDING' AND p.status='PROPOSED' AND p.expires_at > now()
                """).param(playerId).query(Long.class).single()));
        out.put("social", social);

        Map<String, Object> content = new LinkedHashMap<>();
        content.put("trust", "fact");
        content.put("fishing", facts.get("fish"));
        content.put("quests", facts.get("quests"));
        content.put("story", facts.get("story"));
        content.put("minigames", facts.get("minigames"));
        content.put("cooldowns", runner.getOrDefault("blocked", Map.of())); // 실행기가 잠시 쉬게 한 활동 (관측)
        out.put("content", content);

        out.put("goals", goals(playerId));
        out.put("runtime", runtime(playerId, runner));
        out.put("recentEvents", ws.get("recentEvents"));
        return out;
    }

    private Map<String, Object> presence(UUID playerId, Map<String, Object> runner, Instant now) {
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("trust", "observation");
        Map<String, Object> beat = safe(() -> db.sql("""
                SELECT at, state, place, x, z, activity FROM agent_heartbeats WHERE player_id=? ORDER BY at DESC, id DESC LIMIT 1
                """).param(playerId).query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("at", rs.getTimestamp(1).toInstant());
            m.put("state", rs.getString(2));
            m.put("place", rs.getString(3));
            m.put("x", rs.getObject(4));
            m.put("z", rs.getObject(5));
            m.put("activity", rs.getString(6));
            return m;
        }).optional().orElse(null));
        if (beat == null) {
            p.put("online", false);
            p.put("observedAt", null);
            p.put("expiresAt", null);
            p.put("stale", true);
            return p;
        }
        Instant at = (Instant) beat.get("at");
        Instant expires = at.plus(OBSERVATION_TTL);
        boolean fresh = expires.isAfter(now);
        p.put("online", fresh && !"offline".equals(beat.get("state")));
        p.put("onDuty", fresh && !"away".equals(beat.get("state")) && !"offline".equals(beat.get("state")));
        p.put("placeId", beat.get("place"));
        p.put("x", beat.get("x"));
        p.put("z", beat.get("z"));
        p.put("movement", beat.get("state"));
        p.put("vehicle", runner.get("vehicle"));
        p.put("observedAt", at);
        p.put("expiresAt", expires);
        p.put("stale", !fresh);
        return p;
    }

    private Map<String, Object> goals(UUID playerId) {
        Map<String, Object> g = new LinkedHashMap<>();
        g.put("trust", "fact");
        List<Map<String, Object>> rows = safe(() -> db.sql("""
                SELECT goal_key, level, kind, title, status, progress, blocker::text, updated_at FROM agent_goals
                WHERE player_id=? AND status IN ('ACTIVE','BLOCKED')
                ORDER BY CASE level WHEN 'long' THEN 0 WHEN 'mid' THEN 1 ELSE 2 END, priority DESC, goal_key LIMIT 20
                """).param(playerId).query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("key", rs.getString(1));
            m.put("level", rs.getString(2));
            m.put("kind", rs.getString(3));
            m.put("title", rs.getString(4));
            m.put("status", rs.getString(5));
            m.put("progress", rs.getDouble(6));
            m.put("blocker", rs.getString(7));
            m.put("updatedAt", rs.getTimestamp(8).toInstant());
            return m;
        }).list());
        if (rows == null) rows = List.of();
        g.put("longTerm", rows.stream().filter(r -> "long".equals(r.get("level"))).toList());
        Map<String, Object> active = rows.stream().filter(r -> "ACTIVE".equals(r.get("status")) && "short".equals(r.get("level"))).findFirst()
                .orElse(rows.stream().filter(r -> "ACTIVE".equals(r.get("status"))).findFirst().orElse(null));
        g.put("activeGoal", active);
        g.put("currentStep", active == null ? null : active.get("title"));
        g.put("blockers", rows.stream().filter(r -> "BLOCKED".equals(r.get("status"))).toList());
        return g;
    }

    private Map<String, Object> runtime(UUID playerId, Map<String, Object> runner) {
        Map<String, Object> r = new LinkedHashMap<>();
        r.put("trust", "observation");
        Map<String, Object> current = safe(() -> db.sql("""
                SELECT action_key, activity, status, attempts, selected_at, source FROM agent_action_runs
                WHERE player_id=? AND status IN ('SELECTED','STARTED','RUNNING') ORDER BY selected_at DESC, id DESC LIMIT 1
                """).param(playerId).query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("actionKey", rs.getObject(1, UUID.class));
            m.put("activity", rs.getString(2));
            m.put("status", rs.getString(3));
            m.put("attempts", rs.getInt(4));
            m.put("since", rs.getTimestamp(5).toInstant());
            m.put("source", rs.getString(6));
            return m;
        }).optional().orElse(null));
        r.put("currentAction", current);
        r.put("retryCount", current == null ? 0 : (Integer) current.get("attempts") - 1);
        r.put("queued", runner.getOrDefault("agenda", List.of()));
        r.put("lease", leases.view(playerId));
        r.put("aiAvailability", gate.status().get("mode"));
        return r;
    }

    // ---------- 실행 직전 재검사 ----------

    /**
     * 위험한 실행(돈 · 소유권 · 보상) 직전에 서버가 다시 본다.
     * INVALID: 다시 해도 안 됨 (오래된 실행기 · 이미 끝난 같은 일) · BLOCKED: 지금은 안 됨 (상태가 바뀜 · 돈 부족) · READY.
     */
    public Map<String, Object> precheck(UUID playerId, PrecheckRequest req) {
        if (req == null || req.activity() == null || !AgentMind.ID.matcher(req.activity()).matches())
            throw new ApiProblem(400, "INVALID_PRECHECK", "activity 형식이 올바르지 않습니다.");
        if (req.cost() != null && (req.cost() < 0 || req.cost() > 100_000_000))
            throw new ApiProblem(400, "INVALID_PRECHECK", "cost 범위가 올바르지 않습니다.");
        if (req.dedupeKey() != null && !AgentEvaluation.DEDUPE.matcher(req.dedupeKey()).matches())
            throw new ApiProblem(400, "INVALID_PRECHECK", "중복 키 형식이 올바르지 않습니다.");
        Map<String, Object> fresh = world.freshLedger(playerId);
        long ledgerVersion = ((Number) fresh.get("ledgerVersion")).longValue();
        Object coinsObj = map(map(fresh.get("ledger")).get("money")).get("coins");
        long coins = coinsObj instanceof Number n ? n.longValue() : 0;
        String verdict = "READY", code = null;
        try {
            leases.check(playerId, req.fencingToken());
        } catch (ApiProblem e) {
            verdict = "INVALID";
            code = "STALE_LEASE";
        }
        if (code == null && req.dedupeKey() != null && db.sql("""
                SELECT count(*) FROM agent_action_runs WHERE player_id=? AND dedupe_key=? AND status='DONE'
                """).params(playerId, req.dedupeKey()).query(Long.class).single() > 0) {
            verdict = "INVALID";
            code = "ALREADY_DONE";
        }
        if (code == null && req.ledgerVersion() != null && req.ledgerVersion() < ledgerVersion) {
            verdict = "BLOCKED";
            code = "STALE_WORLD_STATE";
        }
        Map<String, Object> property = null;
        if (req.propertyId() != null) {
            UUID parcelId;
            try {
                parcelId = UUID.fromString(req.propertyId());
            } catch (IllegalArgumentException e) {
                throw new ApiProblem(400, "INVALID_PRECHECK", "propertyId 형식이 올바르지 않습니다.");
            }
            property = parcelFacts(playerId, parcelId);
            String blocked = property == null ? "PROPERTY_NOT_FOUND"
                    : !Boolean.TRUE.equals(property.get("residential")) ? "PROPERTY_NOT_RESIDENTIAL"
                    : "MINE".equals(property.get("owner")) ? "ALREADY_OWNED"
                    : "OTHER".equals(property.get("owner")) ? "PROPERTY_SOLD"
                    : !"AVAILABLE".equals(property.get("status")) ? "PROPERTY_UNAVAILABLE"
                    : req.cost() != null && ((Number) property.get("price")).longValue() != req.cost() ? "PRICE_CHANGED"
                    : ((Number) property.get("price")).longValue() > coins ? "INSUFFICIENT_FUNDS" : null;
            if (code == null && blocked != null) {
                verdict = "BLOCKED";
                code = blocked;
            }
            // 운영 구매 단계: 승인 주택 · 최대 지출 (실행기가 보낸 cost 가 아니라 서버 가격으로)
            String limit = property == null || prodRun == null ? null : prodRun.buyCheck(playerId, parcelId, ((Number) property.get("price")).longValue());
            if (code == null && limit != null) {
                verdict = "BLOCKED";
                code = limit;
            }
        }
        // 운영 판매 단계: 팔려는 물고기가 이번 낚시 허용 목록 안이고 지금도 가진 것인가 (전체 판매 · 다른 물고기 거절)
        if (code == null && req.fishIds() != null) {
            String fish = prodRun == null ? "PROD_RUN_NOT_SELL" : prodRun.sellCheck(playerId, req.fishIds());
            if (fish != null) {
                verdict = "BLOCKED";
                code = fish;
            }
        }
        if (code == null && req.cost() != null && req.cost() > coins) {
            verdict = "BLOCKED";
            code = "INSUFFICIENT_FUNDS";
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("verdict", verdict);
        out.put("code", code);
        if (property != null) out.put("property", property);
        out.put("ledgerVersion", ledgerVersion);
        out.put("version", fresh.get("version"));
        out.put("coins", coins);
        out.put("checkedAt", Timestamp.from(clock.instant()).toInstant());
        return out;
    }

    /**
     * 구매 precheck 용 매물 사실: 종류 · 지금 가격(base_price, 구매 API 가 결제하는 값) · 소유(MINE · OTHER · NONE) ·
     * status = 실제 상태(소유 반영, {@link AgentParcelStatus}) · saleStatus = 저장된 판매 상태 칸 그대로 (팔려도 AVAILABLE 로 남을 수 있음)
     */
    private Map<String, Object> parcelFacts(UUID playerId, UUID parcelId) {
        Map<String, Object> m = db.sql("SELECT property_class, sale_status, base_price FROM property_parcels WHERE id=?").param(parcelId)
                .query((rs, i) -> {
                    Map<String, Object> r = new LinkedHashMap<>();
                    r.put("propertyId", parcelId.toString());
                    r.put("propertyClass", rs.getString(1));
                    r.put("residential", java.util.Set.of("HOME", "APARTMENT", "OFFICETEL").contains(rs.getString(1)));
                    r.put("saleStatus", rs.getString(2));
                    r.put("price", rs.getLong(3));
                    return r;
                }).optional().orElse(null);
        if (m == null) return null;
        UUID owner = db.sql("""
                SELECT oa.owner_player_id FROM property_instances pi JOIN owned_assets oa ON oa.id=pi.owned_asset_id
                WHERE pi.parcel_id=? AND pi.released_at IS NULL
                """).param(parcelId).query(UUID.class).optional().orElse(null);
        m.put("owner", owner == null ? "NONE" : owner.equals(playerId) ? "MINE" : "OTHER");
        m.put("status", AgentParcelStatus.of((String) m.get("saleStatus"), owner, playerId));
        // 6단계: 가격 버전 = 가격 이력(property_price_history, base_price 가 바뀌면 DB 트리거가 한 줄)의 마지막 id · 시각.
        // 원장 version 은 매물 가격을 담지 않으므로 집값 변경은 이것과 가격으로 본다
        db.sql("SELECT id, recorded_at FROM property_price_history WHERE parcel_id=? ORDER BY recorded_at DESC, id DESC LIMIT 1").param(parcelId)
                .query((rs, i) -> {
                    m.put("priceRevision", rs.getLong(1));
                    m.put("priceChangedAt", rs.getTimestamp(2).toInstant().toString());
                    return true;
                }).optional();
        return m;
    }

    // ---------- 도움 ----------

    @SuppressWarnings("unchecked")
    static Map<String, Object> map(Object o) {
        return o instanceof Map<?, ?> m ? (Map<String, Object>) m : Map.of();
    }

    /** 칸 하나가 실패해도(표가 없거나 잠김) 스냅샷 전체는 만든다 */
    private static <T> T safe(Supplier<T> read) {
        try {
            return read.get();
        } catch (RuntimeException e) {
            return null;
        }
    }

    boolean isAgent(UUID playerId) {
        return accounts.isAgent(playerId);
    }
}
