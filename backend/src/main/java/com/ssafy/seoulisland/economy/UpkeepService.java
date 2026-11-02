package com.ssafy.seoulisland.economy;

import java.sql.Date;
import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.TemporalAdjusters;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;

/**
 * 집 · 차 주간 유지비 (2번작업 5단계). 한국시간 주(월요일 시작)마다 한 번, 서버가 지금 가진 집 · 차로 금액을 정해 낸다.
 *
 * <p>금액은 클라이언트가 보내지 않는다. 집은 공간 등급(property_type)별, 차는 대수별(최대 {@link UpkeepProperties#maxBilledVehicles()}대)로 센다.
 * 금액은 {@link UpkeepProperties} (`app.upkeep.*`, 기본 집 80/150/400 · 차 60 · 최대 3대).
 * 텃밭 · 가게 · 빈 토지(FARM · FARMLAND · SHOP · LAND)는 집이 아니라 빼고, 부동산 거래 · 소유권은 PropertyEconomyService 를 그대로 쓴다.
 * 내지 않아도 벌칙은 없다 — 2막 "유지비 내고 잔액 남기기" 와 5막 프리미엄 아파트 "정상 유지비 정산" 판정에만 쓴다.
 *
 * <p>잠금: players 행 → upkeep_settlements (uq 가 같은 주 두 번 정산을 막는다). 같은 Idempotency-Key 재전송은 저장된 응답.
 */
@Service
@org.springframework.boot.context.properties.EnableConfigurationProperties(UpkeepProperties.class)
public class UpkeepService {
    static final ZoneId KST = ZoneId.of("Asia/Seoul");

    public record Bill(LocalDate weekStart, int homes, long homeAmount, int vehicles, long vehicleAmount, long total,
            boolean premiumApartment) {}

    public record Settlement(UUID id, LocalDate weekStart, long total, boolean premiumApartment, long balanceAfter, Instant createdAt) {}

    private final JdbcClient db;
    private final BusinessOperations operations;
    private final UpkeepProperties config;

    public UpkeepService(JdbcClient db, BusinessOperations operations, UpkeepProperties config) {
        this.db = db;
        this.operations = operations;
        this.config = config;
    }

    /** 이번 주 시작일 (한국시간 월요일). */
    public static LocalDate weekStart(Instant now) {
        return LocalDate.ofInstant(now, KST).with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
    }

    /** 집 · 차 대수로 주간 금액을 정한다 (DB 없이 계산되는 규칙, 금액은 설정값). */
    public long homeAmount(List<String> homeTypes) {
        return homeTypes.stream().mapToLong(config::home).sum();
    }

    public long vehicleAmount(int vehicles) {
        return config.vehicleWeekly() * Math.min(Math.max(0, vehicles), config.maxBilledVehicles());
    }

    @Transactional(readOnly = true)
    public Bill bill(UUID playerId, Instant now) {
        List<String> homes = homeTypes(playerId);
        int vehicles = vehicles(playerId);
        long home = homeAmount(homes), vehicle = vehicleAmount(vehicles);
        return new Bill(weekStart(now), homes.size(), home, vehicles, vehicle, home + vehicle, ownsPremiumApartment(playerId));
    }

    /** 이번 주 정산 화면: 청구서 · 이번 주 정산 여부 · 최근 정산. */
    @Transactional(readOnly = true)
    public Map<String, Object> view(UUID playerId, Instant now) {
        Bill bill = bill(playerId, now);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("bill", bill);
        out.put("settledThisWeek", settledWeek(playerId, bill.weekStart()));
        out.put("recent", recent(playerId, 5));
        out.put("rates", Map.of("homeWeekly", config.homeWeekly(), "vehicleWeekly", config.vehicleWeekly(),
                "maxBilledVehicles", config.maxBilledVehicles())); // 지금 설정된 금액표 (app.upkeep.*)
        out.put("coinBalance", db.sql("SELECT coin_balance FROM players WHERE id=?").param(playerId).query(Long.class).single());
        return out;
    }

    @Transactional
    public BusinessOperations.Result settle(UUID playerId, String key, Instant now) {
        db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(playerId).query(UUID.class).optional()
                .orElseThrow(() -> new ApiProblem(401, "AUTH_REQUIRED", "플레이어를 찾을 수 없습니다."));
        LocalDate week = weekStart(now);
        return operations.execute(playerId, "UPKEEP_SETTLE", key, "upkeep:v1:" + week, 200, operation -> {
            if (settledWeek(playerId, week))
                throw new ApiProblem(409, "UPKEEP_ALREADY_SETTLED", "이번 주 유지비는 이미 냈어요. 다음 주 월요일에 다시 낼 수 있어요.");
            Bill bill = bill(playerId, now);
            if (bill.total() <= 0)
                throw new ApiProblem(409, "NOTHING_TO_PAY", "유지비를 낼 집이나 차가 없어요.");
            long balance = db.sql("SELECT coin_balance FROM players WHERE id=?").param(playerId).query(Long.class).single();
            if (balance < bill.total())
                throw new ApiProblem(422, "INSUFFICIENT_COIN", "냥이 모자랍니다.", Map.of("price", bill.total(), "coinBalance", balance));
            long after = db.sql("UPDATE players SET coin_balance=coin_balance-?,row_version=row_version+1,updated_at=now() WHERE id=? RETURNING coin_balance")
                    .params(bill.total(), playerId).query(Long.class).single();
            UUID id = UUID.randomUUID();
            db.sql("""
                    INSERT INTO upkeep_settlements(id,player_id,week_start,home_amount,vehicle_amount,total_amount,homes,vehicles,
                      premium_apartment,balance_after,business_operation_id,created_at)
                    VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
                    """).params(id, playerId, Date.valueOf(week), bill.homeAmount(), bill.vehicleAmount(), bill.total(),
                    bill.homes(), bill.vehicles(), bill.premiumApartment(), after, operation, java.sql.Timestamp.from(now)).update();
            db.sql("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id) VALUES(?,?,?,?,'UPKEEP_PAYMENT',?,?)")
                    .params(UUID.randomUUID(), playerId, -bill.total(), after, id, operation).update();
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("settlementId", id);
            body.put("weekStart", week.toString());
            body.put("total", bill.total());
            body.put("premiumApartment", bill.premiumApartment());
            body.put("coinBalance", after);
            return body;
        });
    }

    /** 프리미엄 아파트 = 지금 보유한 APARTMENT 등급 · PENTHOUSE 공간 (5막 판정 기준). */
    public boolean ownsPremiumApartment(UUID playerId) {
        return db.sql("""
                SELECT EXISTS(SELECT 1 FROM owned_assets oa
                  JOIN property_instances pi ON pi.owned_asset_id=oa.id AND pi.released_at IS NULL
                  JOIN property_parcels pp ON pp.id=pi.parcel_id
                 WHERE oa.owner_player_id=? AND oa.asset_type='PROPERTY' AND oa.lifecycle_status='ACTIVE'
                   AND pp.property_class='APARTMENT' AND pp.property_type='PENTHOUSE')
                """).param(playerId).query(Boolean.class).single();
    }

    /** since 이후 정산 기록 (잔액 · 프리미엄 여부 판정용). */
    public List<Settlement> since(UUID playerId, Instant since) {
        return db.sql("""
                SELECT id,week_start,total_amount,premium_apartment,balance_after,created_at FROM upkeep_settlements
                 WHERE player_id=? AND created_at>=? ORDER BY created_at
                """).params(playerId, java.sql.Timestamp.from(since)).query((rs, i) -> settlement(rs)).list();
    }

    private List<Settlement> recent(UUID playerId, int limit) {
        return db.sql("""
                SELECT id,week_start,total_amount,premium_apartment,balance_after,created_at FROM upkeep_settlements
                 WHERE player_id=? ORDER BY created_at DESC LIMIT ?
                """).params(playerId, limit).query((rs, i) -> settlement(rs)).list();
    }

    private static Settlement settlement(java.sql.ResultSet rs) throws java.sql.SQLException {
        return new Settlement(rs.getObject(1, UUID.class), rs.getDate(2).toLocalDate(), rs.getLong(3), rs.getBoolean(4),
                rs.getLong(5), rs.getTimestamp(6).toInstant());
    }

    private boolean settledWeek(UUID playerId, LocalDate week) {
        return db.sql("SELECT EXISTS(SELECT 1 FROM upkeep_settlements WHERE player_id=? AND week_start=?)")
                .params(playerId, Date.valueOf(week)).query(Boolean.class).single();
    }

    private List<String> homeTypes(UUID playerId) {
        return db.sql("""
                SELECT pp.property_type FROM owned_assets oa
                  JOIN property_instances pi ON pi.owned_asset_id=oa.id AND pi.released_at IS NULL
                  JOIN property_parcels pp ON pp.id=pi.parcel_id
                 WHERE oa.owner_player_id=? AND oa.asset_type='PROPERTY' AND oa.lifecycle_status='ACTIVE'
                   AND pp.property_class NOT IN ('FARM','FARMLAND','SHOP','LAND')
                """).param(playerId).query(String.class).list();
    }

    /** 차 = 구매한 차종 + 섬 차고에 실제로 가진 차 (초급 중고차 등). 청구는 최대 3대. */
    private int vehicles(UUID playerId) {
        return db.sql("""
                SELECT (SELECT COUNT(*) FROM player_vehicle_models WHERE player_id=:p)
                     + (SELECT COUNT(*) FROM owned_assets WHERE owner_player_id=:p AND asset_type='VEHICLE' AND lifecycle_status='ACTIVE')
                """).param("p", playerId).query(Integer.class).single();
    }
}
