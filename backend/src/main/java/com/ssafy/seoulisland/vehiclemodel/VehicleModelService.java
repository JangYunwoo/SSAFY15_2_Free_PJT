package com.ssafy.seoulisland.vehiclemodel;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.customization.ChassisFit;
import com.ssafy.seoulisland.customization.CustomizationChassisGuard;
import com.ssafy.seoulisland.economy.CoinLedger;
import com.ssafy.seoulisland.economy.CoinLegType;
import com.ssafy.seoulisland.economy.CoinReasonType;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;
import com.ssafy.seoulisland.vehicle.VehicleWear;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * 차종 · 등급 성능 모델: 상점 목록, 구매, 내 차에 적용, 소유 확인.
 *
 * <p>클라이언트가 보낸 값은 모델 코드 하나뿐이다. 가격 · physics · 소유는 모두 서버가 DB 에서 정한다.
 * 구매는 플레이어 행을 먼저 잠그고 {@link BusinessOperations} 로 멱등하게(같은 키 = 같은 응답, 차감 1번).
 */
@Service
public class VehicleModelService {
    private static final TypeReference<Map<String, Object>> MAP = new TypeReference<>() {};
    private static final TypeReference<List<Object>> LIST = new TypeReference<>() {};
    public static final String STARTER = "open-common";
    public static final String REWARD_F1 = "racing-f1";

    private final JdbcClient db;
    private final BusinessOperations operations;
    private final JsonMapper json;
    private final ApplicationEventPublisher events;
    private final CustomizationChassisGuard chassis;
    private final VehicleGradeLimits limits;
    private final CoinLedger ledger;
    private final VehicleWear wear;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.ssafy.seoulisland.agent.AgentAccounts agentAccounts;

    /** 차에 성능 모델(차종 · 등급)이 적용됨 — 커밋 뒤 섬이 다른 주민에게 차종 외형을 다시 알린다 */
    public record ModelApplied(UUID vehicleAssetId) {
    }

    public VehicleModelService(JdbcClient db, BusinessOperations operations, JsonMapper json, ApplicationEventPublisher events,
            CustomizationChassisGuard chassis, VehicleGradeLimits limits, CoinLedger ledger, VehicleWear wear) {
        this.db = db;
        this.ledger = ledger;
        this.wear = wear;
        this.limits = limits;
        this.chassis = chassis;
        this.operations = operations;
        this.json = json;
        this.events = events;
    }

    /** 모델 한 행 + 차종 · 등급 (계산 전) */
    public record Model(String code, String bodyClass, String bodyClassName, String role, String gradeCode, String gradeName,
            String gradeColor, long gradePrice, String name, Map<String, Object> tuning, Map<String, Object> appearance,
            boolean starter, String status, int sortOrder, Map<String, Object> basePhysics) {
        public long price() { return starter ? 0 : gradePrice; }
    }

    private static final String SELECT_MODELS = """
        SELECT m.model_code, m.body_class, c.display_name AS class_name, c.role, m.grade_code, g.display_name AS grade_name,
               g.color, g.price, m.display_name, m.tuning_config::text AS tuning, m.appearance_config::text AS appearance,
               m.starter, m.status, m.sort_order, c.base_physics::text AS base, c.sort_order AS class_order, g.sort_order AS grade_order
        FROM vehicle_models m JOIN vehicle_body_classes c ON c.code = m.body_class JOIN vehicle_grades g ON g.code = m.grade_code
        """;

    private List<Model> query(String where, Object... params) {
        return db.sql(SELECT_MODELS + where + " ORDER BY class_order, grade_order, m.sort_order").params(params)
                .query((rs, i) -> new Model(rs.getString("model_code"), rs.getString("body_class"), rs.getString("class_name"),
                        rs.getString("role"), rs.getString("grade_code"), rs.getString("grade_name"), rs.getString("color"),
                        rs.getLong("price"), rs.getString("display_name"), read(rs.getString("tuning")),
                        read(rs.getString("appearance")), rs.getBoolean("starter"), rs.getString("status"),
                        rs.getInt("sort_order"), read(rs.getString("base"))))
                .list();
    }

    public Optional<Model> find(String code) {
        if (code == null || !code.matches("[a-z0-9-]{3,40}")) return Optional.empty();
        return query("WHERE m.model_code = ?", code).stream().findFirst();
    }

    /** 모델의 실제 주행값 (서버 계산) */
    public Map<String, Object> physicsOf(Model m) { return VehicleModelRules.physics(m.basePhysics(), m.tuning()); }

    /** 이 플레이어가 가진 모델 코드들 (starter 포함) */
    public Set<String> owned(UUID player) {
        var codes = new java.util.HashSet<>(db.sql("SELECT model_code FROM player_vehicle_models WHERE player_id = ?")
                .param(player).query(String.class).list());
        codes.add(STARTER);
        return codes;
    }

    /** 이 차종(bodyClass) 모델을 하나라도 가졌는지 — 그린 자동차의 슈퍼카 차체 잠금 */
    public boolean ownsBodyClass(UUID player, String bodyClass) {
        return owned(player).stream().map(this::find).flatMap(Optional::stream).anyMatch(m -> bodyClass.equals(m.bodyClass()));
    }

    public boolean owns(UUID player, String code) {
        if (STARTER.equals(code)) return true;
        return db.sql("SELECT count(*) FROM player_vehicle_models WHERE player_id = ? AND model_code = ?")
                .params(player, code).query(Long.class).single() > 0;
    }

    /** 상점 목록: ACTIVE 모델 + (회원이면) 보유 여부 · 잔액 */
    @Transactional(readOnly = true)
    public Map<String, Object> catalog(UUID account) {
        UUID player = account == null ? null : playerOf(account).orElse(null);
        Set<String> owned = player == null ? Set.of(STARTER) : owned(player);
        List<Map<String, Object>> models = new ArrayList<>();
        // 보상 차량은 HIDDEN이라 상점에는 노출하지 않는다. 획득한 회원 차고에는 보여야 장착할 수 있다.
        for (Model m : query("WHERE m.status = 'ACTIVE' OR m.model_code IN (SELECT model_code FROM player_vehicle_models WHERE player_id = ?)",
                player == null ? new UUID(0, 0) : player)) {
            models.add(view(m, owned.contains(m.code())));
        }
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("dailyRoutineCoins", VehicleModelRules.DAILY_ROUTINE_COINS);
        body.put("member", player != null);
        if (player != null) body.put("coinBalance", db.sql("SELECT coin_balance FROM players WHERE id = ?").param(player).query(Long.class).single());
        body.put("models", models);
        return body;
    }

    public Map<String, Object> view(Model m, boolean owned) {
        Map<String, Object> physics = physicsOf(m);
        Map<String, Object> v = new LinkedHashMap<>();
        v.put("modelCode", m.code());
        v.put("bodyClass", m.bodyClass());
        v.put("bodyClassName", m.bodyClassName());
        v.put("role", m.role());
        v.put("grade", Map.of("code", m.gradeCode(), "name", m.gradeName(), "color", m.gradeColor(), "price", m.gradePrice()));
        v.put("name", m.name());
        v.put("price", m.price());
        v.put("physics", physics);
        v.put("stats", VehicleModelRules.stats(physics));
        v.put("appearance", m.appearance());
        v.put("starter", m.starter());
        v.put("status", m.status());
        v.put("owned", owned);
        v.put("sortOrder", m.sortOrder());
        return v;
    }

    /**
     * 모델 사기. 이미 가짐 409 · 기본 모델 409 · 없는/숨긴/은퇴 모델 404 · 잔액 부족 422.
     * 같은 Idempotency-Key 로 다시 보내면 첫 응답을 그대로 돌려준다(차감 없음).
     */
    @Transactional
    public BusinessOperations.Result purchase(UUID account, String code, String key) {
        UUID player = db.sql("SELECT id FROM players WHERE account_id = ? FOR UPDATE").param(account).query(UUID.class).optional()
                .orElseThrow(() -> new ApiProblem(401, "AUTH_REQUIRED", "플레이어를 찾을 수 없습니다."));
        return operations.execute(player, "VEHICLE_MODEL_PURCHASE", key, "vehicle-model:" + code, 201, operation -> {
            if (agentAccounts != null && agentAccounts.isAgent(player)
                    && !db.sql("SELECT EXISTS(SELECT 1 FROM player_driving_licenses WHERE player_id=?)").param(player).query(Boolean.class).single())
                throw new ApiProblem(403, "LICENSE_REQUIRED", "운전면허를 먼저 취득해 주세요.");
            Model m = find(code).filter(x -> "ACTIVE".equals(x.status()))
                    .orElseThrow(() -> new ApiProblem(404, "VEHICLE_MODEL_NOT_FOUND", "살 수 있는 모델이 아니에요."));
            if (m.starter()) throw new ApiProblem(409, "VEHICLE_MODEL_STARTER", "기본 모델은 처음부터 가지고 있어요.");
            if (owns(player, m.code())) throw new ApiProblem(409, "VEHICLE_MODEL_OWNED", "이미 가진 모델이에요.");
            long price = m.price();
            // 2대째부터 등록세 (13번 5장 · 정할 것 #7, 플래그 VEHICLE_REGISTRATION_TAX_ENABLED 기본 꺼짐). 가격과 세금 모두 서버 값
            long tax = wear.registrationTaxFor(player, price);
            long balance = db.sql("SELECT coin_balance FROM players WHERE id = ?").param(player).query(Long.class).single();
            if (balance < price + tax)
                throw new ApiProblem(422, "INSUFFICIENT_COIN", "냥이 모자랍니다.", Map.of("price", price + tax, "coinBalance", balance));
            long after = price > 0
                    ? ledger.debit(player, price, CoinReasonType.VEHICLE_MODEL_PURCHASE, operation, operation, CoinLegType.PRIMARY)
                    : balance;
            if (tax > 0)
                after = ledger.debit(player, tax, CoinReasonType.VEHICLE_REGISTRATION, operation, operation, CoinLegType.PLATFORM_FEE);
            db.sql("INSERT INTO player_vehicle_models(player_id, model_code, price_paid, business_operation_id) VALUES (?, ?, ?, ?)")
                    .params(player, m.code(), price, operation).update();
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("operationId", operation);
            body.put("modelCode", m.code());
            body.put("pricePaid", price);
            body.put("registrationTax", tax);
            body.put("coinBalance", after);
            body.put("model", view(m, true));
            return body;
        });
    }

    /**
     * 내 차(저장된 AI · 기본 차)에 모델 적용. 남의 차 · 없는 차 404 (존재를 알리지 않음), 안 가진 모델 403.
     * 겉모습은 그대로 두고 성능만 바뀐다. null 이면 기본 모델로 되돌린다.
     */
    @Transactional
    public Map<String, Object> applyToVehicle(UUID account, UUID vehicleAssetId, String code) {
        // 등급이 바뀌면 등급별 보유 한도를 다시 센다 — 같은 회원의 동시 적용이 함께 넘지 않게 플레이어 행을 잠근다
        UUID player = db.sql("SELECT id FROM players WHERE account_id = ? FOR UPDATE").param(account).query(UUID.class).optional()
                .orElseThrow(() -> new ApiProblem(401, "AUTH_REQUIRED", "플레이어를 찾을 수 없습니다."));
        boolean mine = db.sql("""
            SELECT count(*) FROM owned_assets a JOIN vehicle_instances v ON v.owned_asset_id = a.id
            WHERE a.id = ? AND a.owner_player_id = ? AND a.asset_type = 'VEHICLE' AND a.lifecycle_status = 'ACTIVE'
            """).params(vehicleAssetId, player).query(Long.class).single() > 0;
        if (!mine) throw new ApiProblem(404, "VEHICLE_NOT_FOUND", "차를 찾을 수 없어요.");
        Model m = find(code == null ? STARTER : code)
                .orElseThrow(() -> new ApiProblem(404, "VEHICLE_MODEL_NOT_FOUND", "없는 모델이에요."));
        if (REWARD_F1.equals(m.code())) {
            throw new ApiProblem(422, "REWARD_VEHICLE_NOT_CUSTOMIZATION",
                    "F1 보상은 차고에서 별도 차량으로 선택해 주세요.");
        }
        if (!owns(player, m.code())) throw new ApiProblem(403, "VEHICLE_MODEL_NOT_OWNED", "먼저 상점에서 이 모델을 사 주세요.");
        requireGradeRoom(player, m.gradeCode(), vehicleAssetId, null);
        // 절차형 차의 장착 꾸미기 스티커가 새 차종 · 실제 차 모델 옆면에 맞아야 한다 (창 · 바퀴 · 범퍼에 가리면 409 + 이유)
        db.sql("""
            SELECT c.data_json::text FROM vehicle_instances vi JOIN vehicle_customizations c ON c.id = vi.active_customization_id
            WHERE vi.owned_asset_id = ? AND vi.appearance_kind = 'PROCEDURAL'
            """).param(vehicleAssetId).query(String.class).optional().ifPresent(text -> {
                Object real = m.appearance() == null ? null : m.appearance().get("realModel");
                ChassisFit.Fit fit = chassis.check(json.readTree(text), m.bodyClass(), real instanceof String s ? s : null);
                if (!fit.ok()) {
                    ChassisFit.Problem p = fit.problems().get(0);
                    throw new ApiProblem(409, "CHASSIS_INCOMPATIBLE", CustomizationChassisGuard.message(fit),
                            Map.of("bodyClass", fit.bodyClass(), "decalIndex", p.index(), "side", p.side(), "reason", p.reason()));
                }
            });
        db.sql("UPDATE vehicle_instances SET model_code = ? WHERE owned_asset_id = ?")
                .params(m.starter() ? null : m.code(), vehicleAssetId).update();
        events.publishEvent(new ModelApplied(vehicleAssetId));
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("vehicleAssetId", vehicleAssetId);
        body.put("modelCode", m.code());
        body.put("model", view(m, true));
        return body;
    }

    /**
     * 활성 차량 응답에 쓸 성능: 차에 적힌 모델을 지금 주인이 가지고 있을 때만 그 모델 physics.
     * 거래로 주인이 바뀌어 새 주인이 그 모델이 없으면 기본 성능으로(성능은 모델 구매로만 산다 · 스펙 §8-6).
     */
    @Transactional(readOnly = true)
    public Optional<Model> effectiveModel(UUID vehicleAssetId, UUID ownerPlayer) {
        String code = db.sql("SELECT model_code FROM vehicle_instances WHERE owned_asset_id = ?").param(vehicleAssetId)
                .query(String.class).optional().orElse(null);
        if (code == null) return Optional.empty();
        if (REWARD_F1.equals(code)) {
            boolean rewardAsset = db.sql("""
                    SELECT EXISTS (SELECT 1 FROM racing_reward_vehicles
                                    WHERE owned_asset_id = ? AND player_id = ?)
                    """).params(vehicleAssetId, ownerPlayer).query(Boolean.class).single();
            if (!rewardAsset) return Optional.empty();
        } else if (!owns(ownerPlayer, code)) return Optional.empty();
        return find(code);
    }

    /** 등급별 보유 한도 (ignoreAsset · ignoreDrawn: 등급이 바뀌는 그 차는 빼고 센다). 넘으면 409 VEHICLE_GRADE_LIMIT */
    public void requireGradeRoom(UUID player, String grade, UUID ignoreAsset, UUID ignoreDrawn) {
        VehicleGradeLimits.Full full = limits.check(player, grade, ignoreAsset, ignoreDrawn);
        if (full != null) throw new ApiProblem(409, "VEHICLE_GRADE_LIMIT", full.message(), full.details());
    }

    /** 플레이어가 고른 모델의 physics (가진 것만). 없으면 404 · 안 가졌으면 403 — 그린 탈것 저장 검증에 쓴다 */
    public Model requireOwned(UUID player, String code) {
        Model m = find(code == null ? STARTER : code)
                .orElseThrow(() -> new ApiProblem(404, "VEHICLE_MODEL_NOT_FOUND", "없는 모델이에요."));
        if (!owns(player, m.code())) throw new ApiProblem(403, "VEHICLE_MODEL_NOT_OWNED", "먼저 상점에서 이 모델을 사 주세요.");
        return m;
    }

    /** 그림 탈것에는 일반 모델만 쓸 수 있다. 완주 보상 F1은 지급된 실차 그대로만 탄다. */
    public Model requireDrawableOwned(UUID player, String code) {
        Model m = requireOwned(player, code);
        if (REWARD_F1.equals(m.code())) {
            throw new ApiProblem(422, "REWARD_VEHICLE_NOT_CUSTOMIZATION",
                    "F1 보상 차량은 그리기 모델로 사용할 수 없어요.");
        }
        return m;
    }

    private Optional<UUID> playerOf(UUID account) {
        return db.sql("SELECT id FROM players WHERE account_id = ?").param(account).query(UUID.class).optional();
    }

    private Map<String, Object> read(String text) {
        return text == null ? Map.of() : json.readValue(text, MAP);
    }

    List<Integer> budgetOf(String grade) {
        String text = db.sql("SELECT bonus_budget::text FROM vehicle_grades WHERE code = ?").param(grade).query(String.class).single();
        return json.readValue(text, LIST).stream().map(o -> ((Number) o).intValue()).toList();
    }

    String lockedStatOf(String bodyClass) {
        return db.sql("SELECT locked_stat FROM vehicle_body_classes WHERE code = ?").param(bodyClass).query(String.class).single();
    }
}
