package com.ssafy.seoulisland.agent;

import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.admin.AdminAuditLog;
import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.admin.AdminWrite;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;

import tools.jackson.databind.json.JsonMapper;

/**
 * 사람 집단 패턴 · 생활(집 · 차) API (로드맵 15단계).
 *
 * <pre>
 * GET  /api/v1/agent/population-patterns          에이전트: 이번 주 사람 집단 패턴 (없으면 usable=false)
 * GET  /api/v1/agent/lifestyle                    에이전트: 섬에서 탈 내 차 · 내 집 · 가진 차종
 * POST /api/v1/agent/lifestyle/vehicle-used       에이전트: 산 차를 실제로 탔다 (하루 한 번 기록)
 * GET  /api/v1/admin/agents/population            관리자: 사람 vs 에이전트 활동 분포 · 7일 다양성 · 실제 유저와 지나치게 같은 프로필 경고
 * POST /api/v1/admin/agents/population/refresh    관리자: 이번 주 패턴 다시 만들기 { reason }
 * GET  /api/v1/admin/agents/home-car              관리자: 집 · 차 목표 · 저축 · 예상 달성 · 막힌 이유 · 산 차를 안 쓰는 경고
 * </pre>
 */
@RestController
public class AgentPopulationController {

    private final AgentPopulation population;
    private final AgentAccounts accounts;
    private final AdminGuard admins;
    private final AdminAuditLog audit;
    private final JdbcClient db;
    private final JsonMapper json;

    public AgentPopulationController(AgentPopulation population, AgentAccounts accounts, AdminGuard admins, AdminAuditLog audit, JdbcClient db,
            JsonMapper json) {
        this.population = population;
        this.accounts = accounts;
        this.admins = admins;
        this.audit = audit;
        this.db = db;
        this.json = json;
    }

    public record Reason(String reason) {
    }

    @GetMapping("/api/v1/agent/population-patterns")
    public Map<String, Object> patterns(@CurrentPlayer PlayerPrincipal me) {
        return population.forAgent(me.playerId());
    }

    @GetMapping("/api/v1/agent/lifestyle")
    public Map<String, Object> lifestyle(@CurrentPlayer PlayerPrincipal me) {
        requireAgent(me.playerId());
        return lifestyleOf(me.playerId());
    }

    Map<String, Object> lifestyleOf(UUID id) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("drivingLicense", db.sql("SELECT EXISTS(SELECT 1 FROM player_driving_licenses WHERE player_id=?)").param(id).query(Boolean.class).single());
        out.put("activeVehicleId", db.sql("""
                SELECT s.vehicle_asset_id FROM player_vehicle_selections s JOIN worlds w ON w.id=s.world_id JOIN owned_assets a ON a.id=s.vehicle_asset_id
                JOIN vehicle_instances v ON v.owned_asset_id=a.id
                WHERE s.player_id=? AND w.code='seoul-island' AND a.owner_player_id=? AND a.lifecycle_status='ACTIVE'
                  AND v.procedural_creator_player_id IS NULL LIMIT 1
                """).params(id, id).query(UUID.class).optional().orElse(null));
        // 거래소에서 산 그린 차는 owned_assets 유형이 DRAWN_VEHICLE 이라 위 선택에 없다 → 그린 차 소환 선택을 따로 본다
        out.put("activeDrawnVehicleId", db.sql("""
                SELECT s.drawn_vehicle_id FROM player_drawn_vehicle_selections s JOIN drawn_vehicles d ON d.id=s.drawn_vehicle_id
                WHERE s.player_id=? AND d.owner_player_id=? AND d.deleted_at IS NULL AND d.hidden_at IS NULL LIMIT 1
                """).params(id, id).query(UUID.class).optional().orElse(null));
        out.put("models", db.sql("""
                SELECT m.model_code, m.price_paid, v.grade_code FROM player_vehicle_models m JOIN vehicle_models v ON v.model_code=m.model_code
                WHERE m.player_id=? ORDER BY m.purchased_at
                """).param(id).query((rs, i) -> Map.<String, Object>of("code", rs.getString(1), "price", rs.getLong(2), "grade", String.valueOf(rs.getString(3)))).list());
        out.put("homes", db.sql("""
                SELECT p.name, p.district, p.property_type, i.purchase_price FROM property_instances i JOIN owned_assets a ON a.id=i.owned_asset_id
                JOIN property_parcels p ON p.id=i.parcel_id WHERE a.owner_player_id=? AND a.lifecycle_status='ACTIVE'
                """).param(id).query((rs, i) -> Map.<String, Object>of("name", rs.getString(1), "district", rs.getString(2), "type", rs.getString(3),
                "price", rs.getLong(4))).list());
        return out;
    }

    @PostMapping("/api/v1/agent/lifestyle/vehicle-used")
    public Map<String, Object> vehicleUsed(@CurrentPlayer PlayerPrincipal me) {
        requireAgent(me.playerId());
        int n = db.sql("""
                INSERT INTO agent_events(event_id, player_id, type, occurred_at, source, trust, payload)
                SELECT gen_random_uuid(), ?, 'vehicle.used', now(), 'runner', 'observation', '{}'::jsonb
                WHERE NOT EXISTS (SELECT 1 FROM agent_events WHERE player_id=? AND type='vehicle.used' AND occurred_at > now() - interval '1 day')
                """).params(me.playerId(), me.playerId()).update();
        return Map.of("recorded", n == 1);
    }

    @GetMapping("/api/v1/admin/agents/population")
    public Map<String, Object> admin(@CurrentPlayer PlayerPrincipal me) {
        admins.require(me.accountId());
        return population.admin();
    }

    @AdminWrite("AGENT_POPULATION_REFRESH")
    @PostMapping("/api/v1/admin/agents/population/refresh")
    public Map<String, Object> refresh(@CurrentPlayer PlayerPrincipal me, @RequestBody Reason req) {
        admins.require(me.accountId());
        String reason = req == null || req.reason() == null ? "" : req.reason().strip();
        if (reason.length() < 2 || reason.length() > 500) throw new ApiProblem(400, "REASON_REQUIRED", "이유를 2~500자로 적어 주세요.");
        Map<String, Object> result = population.refresh(true);
        audit.record(me.playerId(), "AGENT_POPULATION_REFRESH", "AGENT_POPULATION", null, reason, result);
        return result;
    }

    /**
     * 목표까지 예상 일수: 목표 없음 · 7일 벌이 없음이면 null, 이미 모았으면 0.
     * (삼항 연산자에 0 과 null 을 섞으면 null 이 long 으로 풀려 NPE — 벌이가 없는 에이전트가 하나만 있어도 화면 전체가 500 이었다)
     */
    static Long etaDays(Long target, long coins, long earnedWeek) {
        if (target == null) return null;
        if (coins >= target) return 0L;
        if (earnedWeek <= 0) return null;
        return (long) Math.ceil((target - coins) / (earnedWeek / 7.0));
    }

    /** 집 · 차 목표 진행: 프로필 목표 · 지금 냥 · 산 것 · 하루 평균 벌이(7일) · 예상 달성 일수 · 막힌 이유 · 경고 */
    @SuppressWarnings("unchecked")
    @GetMapping("/api/v1/admin/agents/home-car")
    public Map<String, Object> homeCar(@CurrentPlayer PlayerPrincipal me) {
        admins.require(me.accountId());
        Instant weekAgo = Instant.now().minus(Duration.ofDays(7));
        List<Map<String, Object>> rows = new ArrayList<>();
        for (Map<String, Object> a : accounts.players()) {
            UUID id = (UUID) a.get("playerId");
            Map<String, Object> card = db.sql("SELECT card::text FROM agent_cards c JOIN players p ON p.nickname=c.nickname WHERE p.id=? LIMIT 1").param(id)
                    .query(String.class).optional().map(t -> (Map<String, Object>) json.readValue(t, Map.class)).orElse(Map.of());
            Map<String, Object> profile = card.get("profile") instanceof Map<?, ?> p ? (Map<String, Object>) p : Map.of();
            long coins = db.sql("SELECT coin_balance FROM players WHERE id=?").param(id).query(Long.class).optional().orElse(0L);
            long earned = db.sql("SELECT coalesce(sum(amount),0) FROM coin_transactions WHERE player_id=? AND created_at>=? AND amount>0")
                    .params(id, Timestamp.from(weekAgo)).query(Long.class).single();
            Map<String, Object> life = lifestyleOf(id);
            List<Map<String, Object>> models = (List<Map<String, Object>>) life.get("models");
            List<Map<String, Object>> homes = (List<Map<String, Object>>) life.get("homes");
            Map<String, Object> r = new LinkedHashMap<>();
            r.put("playerId", id);
            r.put("nickname", a.get("nickname"));
            r.put("wish", card.get("wish"));
            r.put("homeGoal", profile.get("homeGoal"));
            r.put("carGoal", profile.get("carGoal"));
            r.put("coins", coins);
            r.put("dailyIncome", earned / 7);
            r.put("homes", homes);
            r.put("cars", models.stream().map(m -> m.get("code")).toList());
            Long target = targetPrice(profile, homes.isEmpty(), models.isEmpty());
            r.put("targetPrice", target);
            r.put("etaDays", etaDays(target, coins, earned));
            List<String> warnings = new ArrayList<>();
            boolean usedCar = db.sql("SELECT EXISTS(SELECT 1 FROM agent_events WHERE player_id=? AND type='vehicle.used' AND occurred_at>=?)")
                    .params(id, Timestamp.from(weekAgo)).query(Boolean.class).single();
            if (!models.isEmpty() && life.get("activeVehicleId") == null && life.get("activeDrawnVehicleId") == null) warnings.add("차종을 샀지만 탈 수 있는 내 차(그린 차)가 없어 연습차로 다님");
            else if (!models.isEmpty() && !usedCar) warnings.add("산 차를 7일 동안 타지 않음");
            if (target != null && earned <= 0) warnings.add("최근 7일 수입이 없어 목표에 못 다가감");
            r.put("warnings", warnings);
            rows.add(r);
        }
        // 여러 에이전트가 같은 최고가 차만 사는지
        Map<String, Long> carCounts = new LinkedHashMap<>();
        rows.forEach(r -> ((List<Object>) r.get("cars")).forEach(c -> carCounts.merge(String.valueOf(c), 1L, Long::sum)));
        return Map.of("agents", rows, "carCounts", carCounts);
    }

    /** 목표 가격: 집이 없고 집 목표가 있으면 차종별 대표 집값, 아니면 차 목표 등급 대표 값 (추정) */
    @SuppressWarnings("unchecked")
    Long targetPrice(Map<String, Object> profile, boolean noHome, boolean noCar) {
        Map<String, Object> home = profile.get("homeGoal") instanceof Map<?, ?> h ? (Map<String, Object>) h : null;
        if (noHome && home != null) {
            String tier = String.valueOf(home.get("tier"));
            List<Long> prices = db.sql("SELECT base_price FROM property_parcels WHERE sale_status='AVAILABLE' ORDER BY base_price").query(Long.class).list();
            if (!prices.isEmpty()) return prices.get(Math.min(prices.size() - 1, "premium".equals(tier) ? prices.size() * 4 / 5 : "mid".equals(tier) ? prices.size() / 2 : 0));
        }
        Map<String, Object> car = profile.get("carGoal") instanceof Map<?, ?> c ? (Map<String, Object>) c : null;
        if (noCar && car != null && !"none".equals(car.get("final"))) {
            List<Long> prices = db.sql("SELECT g.price FROM vehicle_models v JOIN vehicle_grades g ON g.code=v.grade_code WHERE v.status='ACTIVE' AND NOT v.starter ORDER BY g.price").query(Long.class).list();
            if (!prices.isEmpty()) {
                String f = String.valueOf(car.get("final"));
                return prices.get(Math.min(prices.size() - 1, "super".equals(f) ? prices.size() - 1 : "sporty".equals(f) ? prices.size() * 2 / 3 : prices.size() / 3));
            }
        }
        return null;
    }

    private void requireAgent(UUID playerId) {
        if (!accounts.isAgent(playerId)) throw new ApiProblem(403, "NOT_AN_AGENT", "에이전트 계정만 쓸 수 있습니다.");
    }
}
