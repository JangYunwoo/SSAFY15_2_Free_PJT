package com.ssafy.seoulisland.business;

import java.sql.Date;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.economy.CoinLedger;
import com.ssafy.seoulisland.economy.CoinLegType;
import com.ssafy.seoulisland.economy.CoinReasonType;
import com.ssafy.seoulisland.economy.NetWorthContributor;
import com.ssafy.seoulisland.economy.UpkeepService;
import com.ssafy.seoulisland.farm.CropCatalog;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;
import com.ssafy.seoulisland.story.StoryActGates;

/**
 * 4막 '나만의 사업을 운영하다' (2번작업 7단계). 기존 수입 원장을 업종별로 묶는 운영 계층이다.
 *
 * <ul>
 *   <li>등록: 4막 이후에만, 서버가 정한 등록비를 낸다. 업종을 바꾸면 이전 사업은 CLOSED 로 남고 정산 이력은 합치지 않는다.</li>
 *   <li>정산: 사업당 한국시간 주마다 한 번. 구간 = 직전 정산(없으면 등록) 시각 → 지금. 매출 · 계약 건수는 {@code income_events},
 *       계약 보너스 · 운영비 · 위약금 · 세금은 {@link BusinessSector#settle} 규칙으로 정하고 그 차액만 지갑에 반영한다.
 *       세금 기준은 {@code BUSINESS_TAX_V2} (켜면 사업이 만든 돈에만, 13번 4-1. 기본 꺼짐 — 13번 #8 사업 v2 전에는 일반 사용자 흑자 2회 · 5막 진입이 막혀서). 이미 저장된 정산 행은 바꾸지 않는다.
 *       요청 본문은 받지 않는다 — 매출 · 세금 · 지갑 증감을 화면이 보내도 쓰지 않는다.</li>
 *   <li>적자여도 사업은 남는다. 4막은 한 사업에서 정산 {@value #STORY_SETTLEMENTS}회 · 흑자 {@value #STORY_PROFITABLE}회 이상이면 5막으로 넘어간다.</li>
 * </ul>
 * 잠금: players 행 → business_profiles / business_settlements (uq 가 같은 주 두 번 정산을 막는다). 같은 Idempotency-Key 재전송은 저장된 응답.
 */
@Service
public class BusinessService implements NetWorthContributor {
    static final int STORY_SETTLEMENTS = 3;
    static final int STORY_PROFITABLE = 2;
    private static final List<String> OPEN_ACTS = List.of("ACT4", "ACT5", "FINALE", "FREE_PLAY");

    public record Profile(UUID id, BusinessSector sector, Instant registeredAt, long registrationFee) {}

    public record Settlement(UUID id, String sector, LocalDate weekStart, int salesCount, int contractTarget, boolean contractMet,
            int inventory, long revenue, long bonus, long operatingCost, long penalty, long tax, long netProfit, long coinDelta,
            Instant createdAt) {}

    /** 이번 구간 미리보기 (정산 전). */
    public record Preview(LocalDate weekStart, Instant periodStart, int salesCount, int contractTarget, boolean contractMet,
            int inventory, BusinessSector.Statement statement, boolean settledThisWeek) {}

    /** 5막 최종 판정용: 지금 사업의 정산 수 · 흑자 수 · 누적 순이익. */
    public record Summary(String sector, int settlements, int profitable, long cumulativeNetProfit, boolean storyGoalMet) {}

    private final JdbcClient db;
    private final BusinessOperations operations;
    private final StoryActGates gates;
    private final CoinLedger ledger;
    private final boolean taxV2;
    private CropCatalog crops;

    public BusinessService(JdbcClient db, BusinessOperations operations, StoryActGates gates, CoinLedger ledger,
            @Value("${app.story.business.tax-v2:false}") boolean taxV2) {
        this.db = db;
        this.operations = operations;
        this.gates = gates;
        this.ledger = ledger;
        this.taxV2 = taxV2;
    }

    @Autowired(required = false)
    void cropCatalog(CropCatalog crops) {
        this.crops = crops;
    }

    @Override
    public String key() {
        return "business";
    }

    /** 사업 자산 = 운영 중인 사업의 등록비 (낸 값 그대로, 시세로 부풀리지 않는다). */
    @Override
    public long value(UUID playerId) {
        return active(playerId).map(Profile::registrationFee).orElse(0L);
    }

    @Transactional
    public Map<String, Object> view(UUID playerId, Instant now) {
        advanceStory(playerId);
        String act = act(playerId);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("enabled", gates.businessRegistrationEnabled());
        out.put("available", act != null && OPEN_ACTS.contains(act));
        out.put("act", act);
        out.put("sectors", Arrays.stream(BusinessSector.values()).map(s -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("code", s.name());
            m.put("label", s.label);
            m.put("description", s.description);
            m.put("registrationFee", s.registrationFee);
            m.put("weeklyOperatingCost", s.weeklyOperatingCost);
            m.put("contractTarget", s.contractTarget);
            return m;
        }).toList());
        var profile = active(playerId);
        out.put("business", profile.orElse(null));
        out.put("preview", profile.map(p -> preview(playerId, p, now)).orElse(null));
        out.put("history", profile.map(p -> history(p.id())).orElse(List.of()));
        out.put("summary", summary(playerId));
        out.put("coinBalance", db.sql("SELECT coin_balance FROM players WHERE id=?").param(playerId).query(Long.class).optional().orElse(0L));
        return out;
    }

    @Transactional
    public BusinessOperations.Result register(UUID playerId, String sectorCode, String key, Instant now) {
        BusinessSector sector = Arrays.stream(BusinessSector.values()).filter(s -> s.name().equals(sectorCode)).findFirst()
                .orElseThrow(() -> new ApiProblem(400, "UNKNOWN_SECTOR", "없는 업종이에요."));
        lock(playerId);
        return operations.execute(playerId, "BUSINESS_REGISTER", key, "business:register:v1:" + sector, 200, operation -> {
            if (!gates.businessRegistrationEnabled())
                throw new ApiProblem(409, "BUSINESS_DISABLED", "지금은 새 사업 등록을 잠시 멈췄어요.");
            String act = act(playerId);
            if (act == null || !OPEN_ACTS.contains(act))
                throw new ApiProblem(409, "BUSINESS_LOCKED", "사업은 콘텐츠 여권을 완성한 뒤(4막) 시작할 수 있어요.");
            var current = active(playerId);
            if (current.isPresent() && current.get().sector() == sector)
                throw new ApiProblem(409, "BUSINESS_ALREADY_REGISTERED", "이미 이 업종으로 사업을 운영 중이에요.");
            long balance = balance(playerId);
            if (balance < sector.registrationFee)
                throw new ApiProblem(422, "INSUFFICIENT_COIN", "냥이 모자랍니다.", Map.of("price", sector.registrationFee, "coinBalance", balance));
            // 업종 변경: 이전 사업은 지우지 않고 닫는다 (정산 이력은 그 사업에 남고 새 사업과 합치지 않는다)
            current.ifPresent(old -> db.sql("UPDATE business_profiles SET status='CLOSED',closed_at=? WHERE id=?")
                    .params(Timestamp.from(now), old.id()).update());
            UUID id = UUID.randomUUID();
            long after = ledger.debit(playerId, sector.registrationFee, CoinReasonType.BUSINESS_REGISTRATION, id, operation, CoinLegType.PRIMARY);
            db.sql("""
                    INSERT INTO business_profiles(id,player_id,sector,status,registration_fee,registered_at,business_operation_id)
                    VALUES(?,?,?,'ACTIVE',?,?,?)
                    """).params(id, playerId, sector.name(), sector.registrationFee, Timestamp.from(now), operation).update();
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("businessId", id);
            body.put("sector", sector.name());
            body.put("registrationFee", sector.registrationFee);
            body.put("switchedFrom", current.map(p -> p.sector().name()).orElse(null));
            body.put("coinBalance", after);
            return body;
        });
    }

    @Transactional
    public BusinessOperations.Result settle(UUID playerId, String key, Instant now) {
        lock(playerId);
        LocalDate week = UpkeepService.weekStart(now);
        return operations.execute(playerId, "BUSINESS_SETTLE", key, "business:settle:v1:" + week, 200, operation -> {
            Profile profile = active(playerId)
                    .orElseThrow(() -> new ApiProblem(409, "NO_BUSINESS", "운영 중인 사업이 없어요. 먼저 업종을 골라 등록해 주세요."));
            Preview preview = preview(playerId, profile, now);
            if (preview.settledThisWeek())
                throw new ApiProblem(409, "BUSINESS_ALREADY_SETTLED", "이번 주 정산은 이미 마쳤어요. 다음 주 월요일에 다시 정산할 수 있어요.");
            var statement = preview.statement();
            long balance = balance(playerId);
            if (balance + statement.coinDelta() < 0)
                throw new ApiProblem(422, "INSUFFICIENT_COIN", "운영비 · 세금을 낼 냥이 모자랍니다.",
                        Map.of("price", -statement.coinDelta(), "coinBalance", balance));
            UUID id = UUID.randomUUID();
            long delta = statement.coinDelta();
            // 조건부 증감 (CoinLedger): 위 확인을 지나쳐도 잔액이 음수로 가거나 DB CHECK 500 으로 새지 않고 422
            long after = delta > 0 ? ledger.credit(playerId, delta, CoinReasonType.BUSINESS_SETTLEMENT, id, operation, CoinLegType.PRIMARY)
                    : delta < 0 ? ledger.debit(playerId, -delta, CoinReasonType.BUSINESS_SETTLEMENT, id, operation, CoinLegType.PRIMARY)
                    : balance;
            db.sql("""
                    INSERT INTO business_settlements(id,business_id,player_id,sector,week_start,period_start,period_end,sales_count,
                      contract_target,contract_met,inventory,revenue,bonus,operating_cost,penalty,tax,net_profit,coin_delta,balance_after,
                      business_operation_id,created_at,tax_basis)
                    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                    """).params(id, profile.id(), playerId, profile.sector().name(), Date.valueOf(week), Timestamp.from(preview.periodStart()),
                    Timestamp.from(now), preview.salesCount(), preview.contractTarget(), preview.contractMet(), preview.inventory(),
                    statement.revenue(), statement.bonus(), statement.operatingCost(), statement.penalty(), statement.tax(),
                    statement.netProfit(), statement.coinDelta(), after, operation, Timestamp.from(now), taxV2 ? "MADE" : "GROSS").update();
            boolean advanced = advanceStory(playerId);
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("settlementId", id);
            body.put("weekStart", week.toString());
            body.put("statement", statement);
            body.put("contractMet", preview.contractMet());
            body.put("profitable", statement.netProfit() > 0);
            body.put("coinBalance", after);
            body.put("actAdvanced", advanced);
            return body;
        });
    }

    /** 지금 사업의 정산 요약 (5막 "사업 정산 3회 · 누적 순이익" 판정). 사업이 없으면 0. */
    public Summary summary(UUID playerId) {
        return active(playerId).map(p -> db.sql("""
                SELECT count(*)::int, count(*) FILTER (WHERE net_profit > 0)::int, COALESCE(SUM(net_profit),0)
                  FROM business_settlements WHERE business_id=?
                """).param(p.id()).query((rs, n) -> {
                    int settlements = rs.getInt(1), profitable = rs.getInt(2);
                    return new Summary(p.sector().name(), settlements, profitable, rs.getLong(3),
                            settlements >= STORY_SETTLEMENTS && profitable >= STORY_PROFITABLE);
                }).single()).orElse(new Summary(null, 0, 0, 0, false));
    }

    /** 4막에서 사업 목표를 채웠으면 5막으로 (한 번만 · 되돌리지 않음). 5막 신규 진입이 꺼져 있으면 4막에 머문다. @return 이번에 넘어갔는가 */
    @Transactional
    public boolean advanceStory(UUID playerId) {
        if (!gates.allowsEntry("ACT5") || !summary(playerId).storyGoalMet()) return false;
        return db.sql("UPDATE main_story_campaign SET act='ACT5',act_started_at=now(),updated_at=now() WHERE player_id=? AND act='ACT4'")
                .param(playerId).update() > 0;
    }

    Preview preview(UUID playerId, Profile profile, Instant now) {
        LocalDate week = UpkeepService.weekStart(now);
        Instant from = db.sql("SELECT max(period_end) FROM business_settlements WHERE business_id=?").param(profile.id())
                .query(Timestamp.class).optional().map(Timestamp::toInstant).orElse(profile.registeredAt());
        boolean settled = db.sql("SELECT EXISTS(SELECT 1 FROM business_settlements WHERE business_id=? AND week_start=?)")
                .params(profile.id(), Date.valueOf(week)).query(Boolean.class).single();
        BusinessSector sector = profile.sector();
        long revenue;
        int sales;
        long assetValue = 0;
        // 판매 건수는 정상 종료 기록 수(하루 한도로 지급이 0 이어도 센다), 매출은 실제 받은 금액
        var row = db.sql("""
                SELECT count(*)::int, COALESCE(SUM(paid_amount),0) FROM income_events
                 WHERE player_id=? AND content_key IN (%s) AND created_at > ? AND created_at <= ?
                """.formatted(String.join(",", sector.contentKeys().stream().map(k -> "'" + k + "'").toList())))
                .params(playerId, Timestamp.from(from), Timestamp.from(now))
                .query((rs, n) -> new long[] {rs.getInt(1), rs.getLong(2)}).single();
        sales = (int) row[0];
        revenue = row[1];
        if (sector == BusinessSector.REAL_ESTATE) {
            // 계약 = 그 주 집 · 차 유지비 정산 1회 (부동산을 갖고 있어야 낼 수 있다)
            sales = db.sql("SELECT count(*)::int FROM upkeep_settlements WHERE player_id=? AND week_start=? AND homes>0")
                    .params(playerId, Date.valueOf(week)).query(Integer.class).single();
            assetValue = db.sql("""
                    SELECT COALESCE(SUM(pi.purchase_price),0) FROM property_instances pi
                      JOIN owned_assets oa ON oa.id=pi.owned_asset_id
                     WHERE oa.owner_player_id=? AND oa.asset_type='PROPERTY' AND oa.lifecycle_status='ACTIVE' AND pi.released_at IS NULL
                    """).param(playerId).query(Long.class).single();
        }
        boolean met = sales >= sector.contractTarget;
        return new Preview(week, from, sales, sector.contractTarget, met, inventory(playerId, sector),
                sector.settle(revenue, met, assetValue, taxV2), settled);
    }

    /** 업종별 재고 (참고용): 보관 중인 물고기 · 작물, 보유 차 · 부동산 수. */
    private int inventory(UUID playerId, BusinessSector sector) {
        return switch (sector) {
            case FISHERY -> db.sql("SELECT count(*)::int FROM sea_fish_catches WHERE player_id=? AND status='OWNED'")
                    .param(playerId).query(Integer.class).single();
            case AGRI -> {
                if (crops == null) yield 0;
                List<String> codes = crops.itemDefinitions().stream()
                        .filter(d -> d.role() == CropCatalog.ItemRole.CROP || d.role() == CropCatalog.ItemRole.RARE)
                        .map(CropCatalog.ItemDef::code).toList();
                if (codes.isEmpty()) yield 0;
                yield db.sql("""
                        SELECT COALESCE(SUM(s.quantity),0)::int FROM inventory_stacks s JOIN item_definitions d ON d.id=s.item_definition_id
                         WHERE s.player_id=:p AND d.code IN (:codes)
                        """).param("p", playerId).param("codes", codes).query(Integer.class).single();
            }
            case MOTORSPORT -> db.sql("""
                    SELECT ((SELECT count(*) FROM player_vehicle_models WHERE player_id=:p)
                          + (SELECT count(*) FROM owned_assets WHERE owner_player_id=:p AND asset_type='VEHICLE' AND lifecycle_status='ACTIVE'))::int
                    """).param("p", playerId).query(Integer.class).single();
            case REAL_ESTATE -> db.sql("""
                    SELECT count(*)::int FROM owned_assets oa JOIN property_instances pi ON pi.owned_asset_id=oa.id AND pi.released_at IS NULL
                     WHERE oa.owner_player_id=? AND oa.asset_type='PROPERTY' AND oa.lifecycle_status='ACTIVE'
                    """).param(playerId).query(Integer.class).single();
        };
    }

    private List<Settlement> history(UUID businessId) {
        return db.sql("""
                SELECT id,sector,week_start,sales_count,contract_target,contract_met,inventory,revenue,bonus,operating_cost,penalty,tax,
                       net_profit,coin_delta,created_at
                  FROM business_settlements WHERE business_id=? ORDER BY created_at DESC LIMIT 12
                """).param(businessId).query((rs, n) -> new Settlement(rs.getObject(1, UUID.class), rs.getString(2),
                        rs.getDate(3).toLocalDate(), rs.getInt(4), rs.getInt(5), rs.getBoolean(6), rs.getInt(7), rs.getLong(8),
                        rs.getLong(9), rs.getLong(10), rs.getLong(11), rs.getLong(12), rs.getLong(13), rs.getLong(14),
                        rs.getTimestamp(15).toInstant())).list();
    }

    private java.util.Optional<Profile> active(UUID playerId) {
        return db.sql("SELECT id,sector,registered_at,registration_fee FROM business_profiles WHERE player_id=? AND status='ACTIVE'")
                .param(playerId).query((rs, n) -> new Profile(rs.getObject(1, UUID.class), BusinessSector.valueOf(rs.getString(2)),
                        rs.getTimestamp(3).toInstant(), rs.getLong(4))).optional();
    }

    private String act(UUID playerId) {
        return db.sql("SELECT act FROM main_story_campaign WHERE player_id=?").param(playerId).query(String.class).optional().orElse(null);
    }

    private void lock(UUID playerId) {
        db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(playerId).query(UUID.class).optional()
                .orElseThrow(() -> new ApiProblem(401, "AUTH_REQUIRED", "플레이어를 찾을 수 없습니다."));
    }

    private long balance(UUID playerId) {
        return db.sql("SELECT coin_balance FROM players WHERE id=?").param(playerId).query(Long.class).single();
    }
}
