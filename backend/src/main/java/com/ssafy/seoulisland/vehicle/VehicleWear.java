package com.ssafy.seoulisland.vehicle;

import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.economy.CoinLedger;
import com.ssafy.seoulisland.economy.CoinLegType;
import com.ssafy.seoulisland.economy.CoinReasonType;
import com.ssafy.seoulisland.economy.UpkeepService;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;

/**
 * 차 내구도 · 수리 · 2대째 등록세 (13번 5장 · 10장 #9, 재화 회수처).
 *
 * <ul>
 *   <li>마모: 레이싱 · 카트 판이 끝나 서버가 결과를 저장할 때({@link #raceFinished}) 그 사람이 지금 타는 차의 판 수를 센다.
 *       {@value #RACES_PER_WEAR}판마다 내구도 −{@value #WEAR_STEP}% (최소 {@value #FLOOR}%). 같은 판(raceKey)은 한 번만.
 *       클라이언트 값은 하나도 받지 않는다. 산 성능 모델이 없는 차(기본 카트 · 가격 0)는 닳지 않는다 (수리비 기준이 없음).</li>
 *   <li>성능: 내구도 {@value #SLOW_BELOW}% 아래면 최고 속도 · 터보 −{@value #SLOW_PCT}% ({@link #speedFactor}).</li>
 *   <li>수리: 수리비 = 차 가격 × 1% × (100 − 내구도)/10 (올림), 한국시간 주(월요일 시작)마다 {@value #WEEKLY_CAP}냥 상한 —
 *       상한을 넘는 부분은 무료. Idempotency-Key 필수, 원장 {@code VEHICLE_REPAIR}.</li>
 *   <li>등록세: 2대째 차부터 가격의 {@value #REGISTRATION_TAX_BPS}bps(5%), 첫 차 {@value #FREE_CARS}대 면제 — 원장 {@code VEHICLE_REGISTRATION}.</li>
 * </ul>
 *
 * <p>차 값(가격 · 수리비 비례 · 등록세)은 고나현 담당이라 둘 다 플래그 기본 꺼짐 ({@code VEHICLE_WEAR_ENABLED} ·
 * {@code VEHICLE_REGISTRATION_TAX_ENABLED}). 꺼져 있으면 마모 · 감속 · 세금이 없고 수리 API 는 409 {@code VEHICLE_WEAR_DISABLED}.
 */
@Service
public class VehicleWear {
    public static final int RACES_PER_WEAR = 10;
    public static final int WEAR_STEP = 10;
    public static final int FLOOR = 50;
    public static final int SLOW_BELOW = 70;
    public static final int SLOW_PCT = 3;
    /** 수리비 = 가격 × (100 − 내구도) × REPAIR_BPS_PER_POINT / 10,000 (= 가격 × 1% × 깎인 % / 10) */
    public static final long REPAIR_BPS_PER_POINT = 10;
    public static final long WEEKLY_CAP = 300;
    public static final long REGISTRATION_TAX_BPS = 500;
    public static final int FREE_CARS = 1;

    private final JdbcClient db;
    private final CoinLedger ledger;
    private final BusinessOperations operations;
    private final boolean wearEnabled;
    private final boolean taxEnabled;

    public VehicleWear(JdbcClient db, CoinLedger ledger, BusinessOperations operations,
            @Value("${app.vehicle.wear.enabled:false}") boolean wearEnabled,
            @Value("${app.vehicle.registration-tax.enabled:false}") boolean taxEnabled) {
        this.db = db;
        this.ledger = ledger;
        this.operations = operations;
        this.wearEnabled = wearEnabled;
        this.taxEnabled = taxEnabled;
    }

    public boolean wearEnabled() { return wearEnabled; }

    public boolean taxEnabled() { return taxEnabled; }

    /** 수리비 (주 상한 적용 전): 가격 × (100 − 내구도) / 1,000, 올림. 가격 0 · 다 고친 차는 0 */
    public static long repairCost(long price, int durability) {
        int missing = Math.max(0, 100 - durability);
        if (price <= 0 || missing == 0) return 0;
        return ceilDiv(Math.multiplyExact(price, missing * REPAIR_BPS_PER_POINT), 10_000);
    }

    /** 판 수가 RACES_PER_WEAR 에 닿으면 내구도 −WEAR_STEP (최소 FLOOR) */
    public static int afterRace(int durability, int racesSinceWear) {
        return racesSinceWear + 1 >= RACES_PER_WEAR ? Math.max(FLOOR, durability - WEAR_STEP) : durability;
    }

    /** 등록세 (2대째부터 · 서버 가격 기준). already = 이미 돈 주고 산 차 수 */
    public static long registrationTax(long price, long already) {
        if (price <= 0 || already < FREE_CARS) return 0;
        return ceilDiv(Math.multiplyExact(price, REGISTRATION_TAX_BPS), 10_000);
    }

    private static long ceilDiv(long a, long b) { return (a + b - 1) / b; }

    /**
     * 판 끝 훅: 서버가 결과 행을 저장하는 같은 트랜잭션에서 부른다 (tick 스레드 아님 — 호출 쪽이 이미 결과 행을 DB 에 쓰는 자리).
     * 플래그 꺼짐 · 같은 판 두 번째 · 탈 차 없음 · 산 모델 없는 차면 아무것도 안 한다.
     */
    @Transactional
    public void raceFinished(UUID player, String raceKey) {
        if (!wearEnabled || player == null || raceKey == null) return;
        String key = raceKey.length() > 120 ? raceKey.substring(0, 120) : raceKey;
        UUID car = db.sql("""
                SELECT s.vehicle_asset_id FROM player_vehicle_selections s JOIN owned_assets a ON a.id = s.vehicle_asset_id
                WHERE s.player_id = ? AND a.owner_player_id = ? AND a.asset_type = 'VEHICLE' AND a.lifecycle_status = 'ACTIVE'
                ORDER BY s.updated_at DESC LIMIT 1
                """).params(player, player).query(UUID.class).optional().orElse(null);
        int fresh = db.sql("""
                INSERT INTO vehicle_wear_events(player_id, race_key, owned_asset_id) VALUES (?, ?, ?)
                ON CONFLICT (player_id, race_key) DO NOTHING
                """).params(player, key, car).update();
        if (fresh == 0 || car == null || price(player, car) <= 0) return;
        db.sql("""
                INSERT INTO vehicle_durability AS d (owned_asset_id, durability, races_since_wear, updated_at)
                VALUES (?, 100, 1, now())
                ON CONFLICT (owned_asset_id) DO UPDATE SET
                  durability = CASE WHEN d.races_since_wear + 1 >= :per THEN GREATEST(:floor, d.durability - :step) ELSE d.durability END,
                  races_since_wear = CASE WHEN d.races_since_wear + 1 >= :per THEN 0 ELSE d.races_since_wear + 1 END,
                  updated_at = now()
                """.replace(":per", String.valueOf(RACES_PER_WEAR)).replace(":floor", String.valueOf(FLOOR))
                .replace(":step", String.valueOf(WEAR_STEP))).param(car).update();
    }

    /** 감속 배율: 플래그 켜짐 + 내구도 SLOW_BELOW 아래면 0.97, 아니면 1 */
    public double speedFactor(UUID car) {
        if (!wearEnabled || car == null) return 1;
        return durability(car) < SLOW_BELOW ? (100 - SLOW_PCT) / 100.0 : 1;
    }

    int durability(UUID car) {
        return db.sql("SELECT durability FROM vehicle_durability WHERE owned_asset_id = ?").param(car).query(Integer.class)
                .optional().orElse(100);
    }

    /** 차 가격 = 그 차에 적힌 성능 모델의 등급 가격 (지금 주인이 산 모델일 때만, 기본 모델 0) — 고나현 값 읽기만 */
    long price(UUID player, UUID car) {
        return db.sql("""
                SELECT g.price FROM vehicle_instances vi JOIN vehicle_models m ON m.model_code = vi.model_code
                  JOIN vehicle_grades g ON g.code = m.grade_code
                WHERE vi.owned_asset_id = ? AND NOT m.starter
                  AND EXISTS (SELECT 1 FROM player_vehicle_models p WHERE p.player_id = ? AND p.model_code = m.model_code)
                """).params(car, player).query(Long.class).optional().orElse(0L);
    }

    private long weekSpent(UUID player, Instant now) {
        Instant from = UpkeepService.weekStart(now).atStartOfDay(java.time.ZoneId.of("Asia/Seoul")).toInstant();
        return db.sql("""
                SELECT COALESCE(-SUM(amount), 0) FROM coin_transactions
                WHERE player_id = ? AND reason_type = 'VEHICLE_REPAIR' AND created_at >= ?
                """).params(player, java.sql.Timestamp.from(from)).query(Long.class).single();
    }

    /** 정비소 목록: 내 차(산 모델이 있는 것) 내구도 · 수리비 · 이번 주 남은 상한 */
    @Transactional(readOnly = true)
    public Map<String, Object> garage(UUID player) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("enabled", wearEnabled);
        out.put("weeklyCap", WEEKLY_CAP);
        out.put("slowBelow", SLOW_BELOW);
        out.put("slowPct", SLOW_PCT);
        out.put("racesPerWear", RACES_PER_WEAR);
        if (!wearEnabled) {
            out.put("items", List.of());
            return out;
        }
        long spent = weekSpent(player, Instant.now());
        long left = Math.max(0, WEEKLY_CAP - spent);
        out.put("weeklySpent", spent);
        out.put("weeklyRemaining", left);
        List<Map<String, Object>> items = new ArrayList<>();
        for (UUID car : db.sql("""
                SELECT a.id FROM owned_assets a WHERE a.owner_player_id = ? AND a.asset_type = 'VEHICLE' AND a.lifecycle_status = 'ACTIVE'
                ORDER BY a.created_at
                """).param(player).query(UUID.class).list()) {
            long price = price(player, car);
            if (price <= 0) continue;
            int d = durability(car);
            long cost = repairCost(price, d);
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("vehicleAssetId", car);
            m.put("durability", d);
            m.put("slowed", d < SLOW_BELOW);
            m.put("cost", cost);
            m.put("charge", Math.min(cost, left));
            items.add(m);
        }
        out.put("items", items);
        return out;
    }

    /**
     * 수리: 내 차만 (남의 차 · 없는 차 404), 이미 100% 면 409, 잔액 부족 422. 금액 · 내구도는 서버가 정한다.
     * 같은 Idempotency-Key 재전송 = 첫 응답 그대로 (차감 1번).
     */
    @Transactional
    public BusinessOperations.Result repair(UUID player, UUID car, String key) {
        if (!wearEnabled) throw new ApiProblem(409, "VEHICLE_WEAR_DISABLED", "지금은 정비소가 문을 닫았어요.");
        db.sql("SELECT id FROM players WHERE id = ? FOR UPDATE").param(player).query(UUID.class).optional()
                .orElseThrow(() -> new ApiProblem(401, "AUTH_REQUIRED", "플레이어를 찾을 수 없습니다."));
        return operations.execute(player, "VEHICLE_REPAIR", key, "vehicle-repair:" + car, 200, operation -> {
            boolean mine = db.sql("""
                    SELECT count(*) FROM owned_assets WHERE id = ? AND owner_player_id = ? AND asset_type = 'VEHICLE' AND lifecycle_status = 'ACTIVE'
                    """).params(car, player).query(Long.class).single() > 0;
            if (!mine) throw new ApiProblem(404, "VEHICLE_NOT_FOUND", "차를 찾을 수 없어요.");
            int before = durability(car);
            if (before >= 100) throw new ApiProblem(409, "VEHICLE_NOT_DAMAGED", "고칠 곳이 없어요.");
            long cost = repairCost(price(player, car), before);
            long left = Math.max(0, WEEKLY_CAP - weekSpent(player, Instant.now()));
            long charge = Math.min(cost, left);
            long balance = charge > 0
                    ? ledger.debit(player, charge, CoinReasonType.VEHICLE_REPAIR, car, operation, CoinLegType.PRIMARY)
                    : db.sql("SELECT coin_balance FROM players WHERE id = ?").param(player).query(Long.class).single();
            db.sql("UPDATE vehicle_durability SET durability = 100, races_since_wear = 0, updated_at = now() WHERE owned_asset_id = ?")
                    .param(car).update();
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("operationId", operation);
            body.put("vehicleAssetId", car);
            body.put("durabilityBefore", before);
            body.put("durability", 100);
            body.put("cost", cost);
            body.put("charged", charge);
            body.put("weeklyRemaining", left - charge);
            body.put("coinBalance", balance);
            return body;
        });
    }

    /** 2대째 차 등록세 (차 구매 트랜잭션 안, 플레이어 행 잠금 뒤). 플래그 꺼짐이면 0 */
    public long registrationTaxFor(UUID player, long price) {
        if (!taxEnabled) return 0;
        long already = db.sql("SELECT count(*) FROM player_vehicle_models WHERE player_id = ? AND price_paid > 0")
                .param(player).query(Long.class).single();
        return registrationTax(price, already);
    }
}
