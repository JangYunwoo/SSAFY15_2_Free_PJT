package com.ssafy.seoulisland.business;

import java.sql.Date;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.Duration;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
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
import com.ssafy.seoulisland.farm.FarmInventory;
import com.ssafy.seoulisland.fishing.FishPricing;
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
 *       세금 기준은 {@code BUSINESS_TAX_V2} (켜면 사업이 만든 돈에만, 13번 4-1. 기본 켜짐 — #8 사업 v2 와 함께 켠다: v2 없이 켜면 일반 사용자 흑자 2회 · 5막 진입이 막힌다, sim-results 2026-11-01-business-v2). 이미 저장된 정산 행은 바꾸지 않는다.
 *       요청 본문은 받지 않는다 — 매출 · 세금 · 지갑 증감을 화면이 보내도 쓰지 않는다.</li>
 *   <li>적자여도 사업은 남는다. 4막은 한 사업에서 정산 {@value #STORY_SETTLEMENTS}회 · 흑자 {@value #STORY_PROFITABLE}회 이상이면 5막으로 넘어간다.</li>
 * </ul>
 * 잠금: players 행 → business_profiles / business_settlements (uq 가 같은 주 두 번 정산을 막는다). 같은 Idempotency-Key 재전송은 저장된 응답.
 *
 * <p>사업 v2 ({@code BUSINESS_V2_ENABLED}, 13번 4-2 · 4-3): 사업장(없으면 노점) · 설비 단계 · 납품 재고 · 주간 판매(× 1.3) · 활동 미션 ·
 * 평판 · 주간 수익 상한. 납품은 내가 잡은 생선(OWNED → BUSINESS, 판매와 같은 행을 두고 겨뤄 한쪽만) · 내가 수확한 작물만 받는다.
 * 정산 구간은 최대 7일, 정산은 사람이 눌러야 하고, 판매 개수 · 순이익 상한으로 방치형 무한 수익을 막는다. 꺼지면 예전 규칙 그대로.
 */
@Service
public class BusinessService implements NetWorthContributor {
    static final int STORY_SETTLEMENTS = 3;
    static final int STORY_PROFITABLE = 2;
    private static final List<String> OPEN_ACTS = List.of("ACT4", "ACT5", "FINALE", "FREE_PLAY");

    public record Profile(UUID id, BusinessSector sector, Instant registeredAt, long registrationFee, int equipmentLevel, int reputation,
            UUID sitePropertyId, long investmentTotal) {}

    public record Settlement(UUID id, String sector, LocalDate weekStart, int salesCount, int contractTarget, boolean contractMet,
            int inventory, long revenue, long bonus, long operatingCost, long penalty, long tax, long netProfit, long coinDelta,
            Instant createdAt) {}

    /** 이번 구간 미리보기 (정산 전). */
    public record Preview(LocalDate weekStart, Instant periodStart, int salesCount, int contractTarget, boolean contractMet,
            int inventory, BusinessSector.Statement statement, boolean settledThisWeek, boolean v2, boolean missionsDone, int skippedWeeks) {}

    /** v2 정산 때 재고 한 줄에서 팔 · 버릴 개수와 한 개 값. */
    private record SaleLine(UUID stockId, int sell, int discard, long unitValue) {}

    private record Calc(Preview preview, List<SaleLine> lines) {}

    private static final ZoneId KST = ZoneId.of("Asia/Seoul");

    /** 5막 최종 판정용: 지금 사업의 정산 수 · 흑자 수 · 누적 순이익. */
    public record Summary(String sector, int settlements, int profitable, long cumulativeNetProfit, boolean storyGoalMet) {}

    private final JdbcClient db;
    private final BusinessOperations operations;
    private final StoryActGates gates;
    private final CoinLedger ledger;
    private final boolean taxV2;
    private final boolean v2;
    private final BusinessSiteProvider sites;
    private CropCatalog crops;
    private FarmInventory farmInventory;

    public BusinessService(JdbcClient db, BusinessOperations operations, StoryActGates gates, CoinLedger ledger,
            @Value("${app.story.business.tax-v2:true}") boolean taxV2,
            @Value("${app.story.business.v2:true}") boolean v2, BusinessSiteProvider sites) {
        this.db = db;
        this.operations = operations;
        this.gates = gates;
        this.ledger = ledger;
        this.taxV2 = taxV2;
        this.v2 = v2;
        this.sites = sites;
    }

    @Autowired(required = false)
    void cropCatalog(CropCatalog crops) {
        this.crops = crops;
    }

    @Autowired(required = false)
    void farmInventory(FarmInventory farmInventory) {
        this.farmInventory = farmInventory;
    }

    public boolean v2Enabled() {
        return v2;
    }

    @Override
    public String key() {
        return "business";
    }

    /** 사업 자산 = 운영 중인 사업의 등록비 + 설비 투자 (낸 값 그대로, 시세로 부풀리지 않는다). */
    @Override
    public long value(UUID playerId) {
        return active(playerId).map(p -> p.registrationFee() + p.investmentTotal()).orElse(0L);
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
        out.put("v2", v2);
        out.put("business", profile.orElse(null));
        out.put("preview", profile.map(p -> calc(playerId, p, now).preview()).orElse(null));
        out.put("history", profile.map(p -> history(p.id())).orElse(List.of()));
        out.put("summary", summary(playerId));
        out.put("coinBalance", db.sql("SELECT coin_balance FROM players WHERE id=?").param(playerId).query(Long.class).optional().orElse(0L));
        if (v2) out.put("operations", operationsView(playerId, profile.orElse(null), now));
        return out;
    }

    /** v2 화면: 사업장 · 설비 · 평판 · 재고 · 이번 주 미션 · 손님 주문(정답 없이) · 납품할 수 있는 것. 숫자는 모두 서버 값. */
    private Map<String, Object> operationsView(UUID playerId, Profile profile, Instant now) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("sites", sites.eligibleSites(playerId));
        out.put("stallSalesBps", BusinessV2Rules.STALL_BPS);
        out.put("equipmentPrices", Map.of("2", BusinessV2Rules.EQUIPMENT_PRICE[2], "3", BusinessV2Rules.EQUIPMENT_PRICE[3]));
        out.put("profitCaps", Map.of("1", BusinessV2Rules.PROFIT_CAP[1], "2", BusinessV2Rules.PROFIT_CAP[2], "3", BusinessV2Rules.PROFIT_CAP[3]));
        if (profile == null) return out;
        LocalDate week = UpkeepService.weekStart(now);
        var site = site(playerId, profile);
        Map<String, Object> equipment = new LinkedHashMap<>();
        equipment.put("level", profile.equipmentLevel());
        equipment.put("maxLevel", BusinessV2Rules.MAX_EQUIPMENT);
        equipment.put("nextPrice", BusinessV2Rules.nextEquipmentPrice(profile.equipmentLevel()));
        equipment.put("profitCap", BusinessV2Rules.profitCap(profile.equipmentLevel()));
        out.put("equipment", equipment);
        out.put("reputation", profile.reputation());
        out.put("site", site == null ? Map.of("stall", true, "label", "노점", "salesBps", BusinessV2Rules.STALL_BPS)
                : Map.of("stall", false, "label", site.label(), "salesBps", site.salesBps(), "propertyId", site.propertyId()));
        out.put("missions", missions(playerId, profile, week, now));
        var order = BusinessV2Rules.customerOrder(profile.sector(), profile.id(), week);
        out.put("customerOrder", Map.of("hint", order.hint(), "options", order.options()));
        out.put("flyer", Map.of("price", BusinessV2Rules.FLYER_PRINT_PRICE, "reputation", BusinessV2Rules.FLYER_PRINT_REPUTATION,
                "left", Math.max(0, BusinessV2Rules.FLYER_PRINTS_PER_WEEK - flyersPrinted(profile.id(), week))));
        out.put("stock", stockRows(profile.id()).stream().map(r -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("itemCode", r.itemCode());
            m.put("quantity", r.remaining());
            m.put("unitValue", BusinessV2Rules.unitValueAt(r.unitValue(), r.deliveredAt(), now));
            m.put("deliveredAt", r.deliveredAt());
            return m;
        }).toList());
        out.put("deliverable", deliverable(playerId, profile.sector()));
        out.put("sectorSwitchAt", profile.registeredAt().plus(BusinessV2Rules.SECTOR_SWITCH_COOLDOWN));
        return out;
    }

    @Transactional
    public BusinessOperations.Result register(UUID playerId, String sectorCode, String key, Instant now) {
        return register(playerId, sectorCode, null, key, now);
    }

    /** @param siteId 사업장으로 쓸 내 부동산 (v2, null = 노점). 서버가 {@link BusinessSiteProvider} 로 자격을 다시 확인한다. */
    @Transactional
    public BusinessOperations.Result register(UUID playerId, String sectorCode, UUID siteId, String key, Instant now) {
        BusinessSector sector = Arrays.stream(BusinessSector.values()).filter(s -> s.name().equals(sectorCode)).findFirst()
                .orElseThrow(() -> new ApiProblem(400, "UNKNOWN_SECTOR", "없는 업종이에요."));
        lock(playerId);
        String fingerprint = "business:register:v1:" + sector + (siteId == null ? "" : ":" + siteId);
        return operations.execute(playerId, "BUSINESS_REGISTER", key, fingerprint, 200, operation -> {
            if (!gates.businessRegistrationEnabled())
                throw new ApiProblem(409, "BUSINESS_DISABLED", "지금은 새 사업 등록을 잠시 멈췄어요.");
            String act = act(playerId);
            if (act == null || !OPEN_ACTS.contains(act))
                throw new ApiProblem(409, "BUSINESS_LOCKED", "사업은 콘텐츠 스탬프을 완성한 뒤(4막) 시작할 수 있어요.");
            var current = active(playerId);
            if (current.isPresent() && current.get().sector() == sector)
                throw new ApiProblem(409, "BUSINESS_ALREADY_REGISTERED", "이미 이 업종으로 사업을 운영 중이에요.");
            if (siteId != null && !v2)
                throw new ApiProblem(409, "BUSINESS_V2_DISABLED", "지금은 사업장을 고를 수 없어요.");
            if (siteId != null && sites.eligibleSites(playerId).stream().noneMatch(x -> siteId.equals(x.propertyId())))
                throw new ApiProblem(422, "BUSINESS_SITE_NOT_ELIGIBLE", "사업장으로 쓸 수 없는 곳이에요.");
            if (v2 && current.isPresent()) {
                // 4-3: 업종 변경은 4주에 한 번
                Instant allowedAt = current.get().registeredAt().plus(BusinessV2Rules.SECTOR_SWITCH_COOLDOWN);
                if (now.isBefore(allowedAt))
                    throw new ApiProblem(409, "BUSINESS_SWITCH_COOLDOWN", "업종은 4주에 한 번만 바꿀 수 있어요.",
                            Map.of("allowedAt", allowedAt.toString()));
            }
            long balance = balance(playerId);
            if (balance < sector.registrationFee)
                throw new ApiProblem(422, "INSUFFICIENT_COIN", "냥이 모자랍니다.", Map.of("price", sector.registrationFee, "coinBalance", balance));
            // 업종 변경: 이전 사업은 지우지 않고 닫는다 (정산 이력은 그 사업에 남고 새 사업과 합치지 않는다)
            current.ifPresent(old -> db.sql("UPDATE business_profiles SET status='CLOSED',closed_at=? WHERE id=?")
                    .params(Timestamp.from(now), old.id()).update());
            UUID id = UUID.randomUUID();
            long after = ledger.debit(playerId, sector.registrationFee, CoinReasonType.BUSINESS_REGISTRATION, id, operation, CoinLegType.PRIMARY);
            db.sql("""
                    INSERT INTO business_profiles(id,player_id,sector,status,registration_fee,registered_at,business_operation_id,site_property_id)
                    VALUES(?,?,?,'ACTIVE',?,?,?,?)
                    """).params(id, playerId, sector.name(), sector.registrationFee, Timestamp.from(now), operation, siteId).update();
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
            Calc calc = calc(playerId, profile, now);
            Preview preview = calc.preview();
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
                      business_operation_id,created_at,tax_basis,stock_sold,stock_value,markup,packaging_cost,profit_cap_cut,sales_cap,v2)
                    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                    """).params(id, profile.id(), playerId, profile.sector().name(), Date.valueOf(week), Timestamp.from(preview.periodStart()),
                    Timestamp.from(now), preview.salesCount(), preview.contractTarget(), preview.contractMet(), preview.inventory(),
                    statement.revenue(), statement.bonus(), statement.operatingCost(), statement.penalty(), statement.tax(),
                    statement.netProfit(), statement.coinDelta(), after, operation, Timestamp.from(now), taxV2 ? "MADE" : "GROSS",
                    statement.stockSold(), statement.stockValue(), statement.markup(), statement.packagingCost(), statement.profitCapCut(),
                    statement.salesCap(), preview.v2()).update();
            Integer reputation = preview.v2() ? settleOperations(profile, id, calc, now) : null;
            boolean advanced = advanceStory(playerId);
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("settlementId", id);
            body.put("weekStart", week.toString());
            body.put("statement", statement);
            body.put("contractMet", preview.contractMet());
            body.put("profitable", statement.netProfit() > 0);
            body.put("coinBalance", after);
            body.put("actAdvanced", advanced);
            if (reputation != null) {
                body.put("reputation", reputation);
                body.put("missionsDone", preview.missionsDone());
            }
            return body;
        });
    }

    /** v2 정산 뒤: 판 재고 · 버린 재고 반영, 평판 변화 기록. @return 정산 뒤 평판 */
    private int settleOperations(Profile profile, UUID settlementId, Calc calc, Instant now) {
        for (SaleLine line : calc.lines()) {
            int changed = db.sql("UPDATE business_stock SET sold_qty=sold_qty+?,discarded_qty=discarded_qty+? WHERE id=? AND qty-sold_qty-discarded_qty>=?")
                    .params(line.sell(), line.discard(), line.stockId(), line.sell() + line.discard()).update();
            if (changed != 1) throw new ApiProblem(409, "BUSINESS_STOCK_CHANGED", "재고가 바뀌었어요. 다시 정산해 주세요.");
        }
        Preview p = calc.preview();
        int rep = profile.reputation();
        List<Object[]> changes = new ArrayList<>();
        if (p.missionsDone()) changes.add(new Object[] { "MISSIONS_DONE", BusinessV2Rules.REP_MISSIONS_DONE });
        changes.add(p.contractMet() ? new Object[] { "CONTRACT_MET", BusinessV2Rules.REP_CONTRACT_MET }
                : new Object[] { "PENALTY", BusinessV2Rules.REP_PENALTY });
        int skipped = Math.min(BusinessV2Rules.MAX_SKIPPED_WEEKS, p.skippedWeeks());
        if (skipped > 0) changes.add(new Object[] { "SKIPPED_WEEKS", BusinessV2Rules.REP_SKIPPED_WEEK * skipped });
        int overflow = (int) Math.min(BusinessV2Rules.REP_OVERFLOW_MAX, p.statement().profitCapCut() / BusinessV2Rules.REP_OVERFLOW_UNIT);
        if (overflow > 0) changes.add(new Object[] { "PROFIT_OVERFLOW", overflow });
        for (Object[] c : changes) {
            int next = BusinessV2Rules.clampReputation(rep + (int) c[1]);
            db.sql("INSERT INTO business_reputation_events(business_id,settlement_id,reason,delta,reputation_after,created_at) VALUES(?,?,?,?,?,?)")
                    .params(profile.id(), settlementId, c[0], next - rep, next, Timestamp.from(now)).update();
            rep = next;
        }
        db.sql("UPDATE business_profiles SET reputation=? WHERE id=?").params(rep, profile.id()).update();
        db.sql("UPDATE business_settlements SET reputation_after=? WHERE id=?").params(rep, settlementId).update();
        return rep;
    }

    // ---------------------------------------------------------------- v2 동작 (설비 · 납품 · 손님 응대)

    /**
     * 설비 한 단계 올리기 (Lv1 → 2: 4,000 · 2 → 3: 10,000, 원장 BUSINESS_INVESTMENT). 금액은 서버 값.
     *
     * @param expectedLevel 화면이 올리려는 단계 (선택). 지금 단계 + 1 과 다르면 409 — 동시에 두 번 눌러도 한 단계만 오른다.
     */
    @Transactional
    public BusinessOperations.Result upgradeEquipment(UUID playerId, Integer expectedLevel, String key, Instant now) {
        lock(playerId);
        requireV2();
        String fingerprint = "business:equipment:v1:" + (expectedLevel == null ? "next" : expectedLevel);
        return operations.execute(playerId, "BUSINESS_EQUIPMENT", key, fingerprint, 200, operation -> {
            Profile p = requireActive(playerId);
            int next = p.equipmentLevel() + 1;
            if (p.equipmentLevel() >= BusinessV2Rules.MAX_EQUIPMENT)
                throw new ApiProblem(409, "BUSINESS_EQUIPMENT_MAX", "설비가 이미 최고 단계예요.");
            if (expectedLevel != null && expectedLevel != next)
                throw new ApiProblem(409, "BUSINESS_EQUIPMENT_LEVEL_CHANGED", "설비 단계가 바뀌었어요. 화면을 새로 고쳐 주세요.",
                        Map.of("level", p.equipmentLevel()));
            long price = BusinessV2Rules.nextEquipmentPrice(p.equipmentLevel());
            long after = ledger.debit(playerId, price, CoinReasonType.BUSINESS_INVESTMENT, p.id(), operation, CoinLegType.PRIMARY);
            int changed = db.sql("""
                    UPDATE business_profiles SET equipment_level=equipment_level+1,investment_total=investment_total+?
                     WHERE id=? AND status='ACTIVE' AND equipment_level=?
                    """).params(price, p.id(), p.equipmentLevel()).update();
            if (changed != 1) throw new ApiProblem(409, "BUSINESS_EQUIPMENT_LEVEL_CHANGED", "설비 단계가 바뀌었어요. 화면을 새로 고쳐 주세요.");
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("level", next);
            body.put("price", price);
            body.put("profitCap", BusinessV2Rules.profitCap(next));
            body.put("coinBalance", after);
            return body;
        });
    }

    public record CropLine(String itemCode, int quantity) {}

    /**
     * 사업 창고에 납품 (수산: 내가 잡은 생선 id · 농산: 내가 수확한 작물 코드 · 수량). 돈은 받지 않고, 값은 서버가 시장 판매가로 매긴다.
     * 생선은 OWNED 행을 BUSINESS 로 바꿔 시장 판매와 같은 행을 두고 겨룬다 — 한쪽만 된다.
     * 작물은 수확 기록(FARM_HARVEST)으로 들어온 만큼만 (마켓 · 다른 경로로 들어온 작물은 납품 불가).
     */
    @Transactional
    public BusinessOperations.Result deliver(UUID playerId, List<UUID> fishIds, List<CropLine> cropLines, String key, Instant now) {
        List<UUID> fish = fishIds == null ? List.of() : fishIds;
        List<CropLine> cropsIn = cropLines == null ? List.of() : cropLines;
        if (fish.isEmpty() && cropsIn.isEmpty()) throw new ApiProblem(400, "BUSINESS_STOCK_EMPTY", "납품할 물건을 골라 주세요.");
        if (fish.size() > BusinessV2Rules.MAX_DELIVERY_FISH || fish.stream().anyMatch(java.util.Objects::isNull)
                || new LinkedHashSet<>(fish).size() != fish.size())
            throw new ApiProblem(400, "BUSINESS_STOCK_INVALID", "납품할 생선 목록이 올바르지 않아요.");
        if (cropsIn.size() > 10 || cropsIn.stream().anyMatch(c -> c == null || c.itemCode() == null || c.quantity() < 1
                || c.quantity() > BusinessV2Rules.MAX_DELIVERY_CROP) || cropsIn.stream().map(CropLine::itemCode).distinct().count() != cropsIn.size())
            throw new ApiProblem(400, "BUSINESS_STOCK_INVALID", "납품할 작물 수량이 올바르지 않아요.");
        lock(playerId);
        requireV2();
        StringBuilder fp = new StringBuilder("business:stock:v1:");
        fish.stream().map(UUID::toString).sorted().forEach(id -> fp.append(id).append(','));
        fp.append('|');
        cropsIn.stream().sorted(Comparator.comparing(CropLine::itemCode)).forEach(c -> fp.append(c.itemCode()).append('=').append(c.quantity()).append(','));
        return operations.execute(playerId, "BUSINESS_STOCK_IN", key, fp.toString(), 200, operation -> {
            Profile profile = requireActive(playerId);
            boolean fishery = profile.sector() == BusinessSector.FISHERY, agri = profile.sector() == BusinessSector.AGRI;
            if (!fishery && !agri) throw new ApiProblem(409, "BUSINESS_STOCK_NOT_USED", "이 업종은 납품 재고를 쓰지 않아요.");
            if ((fishery && !cropsIn.isEmpty()) || (agri && !fish.isEmpty()))
                throw new ApiProblem(422, "BUSINESS_STOCK_WRONG_ITEM", fishery ? "수산 유통은 생선만 납품해요." : "농산 유통은 작물만 납품해요.");
            int units = fish.size() + cropsIn.stream().mapToInt(CropLine::quantity).sum();
            int held = stockRows(profile.id()).stream().mapToInt(StockRow::remaining).sum();
            if (held + units > BusinessV2Rules.MAX_STOCK_UNITS)
                throw new ApiProblem(422, "BUSINESS_STOCK_FULL", "창고가 가득 찼어요. 정산으로 먼저 팔아 주세요.",
                        Map.of("held", held, "max", BusinessV2Rules.MAX_STOCK_UNITS));
            List<Map<String, Object>> lines = new ArrayList<>();
            long total = 0;
            for (UUID fishId : fish) {
                // 시장 판매와 같은 조건(OWNED · 내 것)으로 한 행을 바꾼다 — 먼저 바꾼 쪽만 된다
                var row = db.sql("""
                        UPDATE sea_fish_catches f SET status='BUSINESS'
                          FROM fish_species s
                         WHERE f.id=? AND f.player_id=? AND f.status='OWNED' AND s.code=f.species_code
                        RETURNING f.species_code, s.name, f.length_cm, s.base_price, s.cm_divisor, f.sale_price
                        """).params(fishId, playerId).query((rs, n) -> new Object[] { rs.getString(1), rs.getString(2),
                                rs.getObject(6) != null ? rs.getLong(6) : FishPricing.price(rs.getLong(4), rs.getInt(3), rs.getBigDecimal(5)) })
                        .optional()
                        .orElseThrow(() -> new ApiProblem(409, "FISH_NOT_OWNED", "납품할 수 없는 생선이에요 (이미 팔았거나 내 생선이 아니에요)."));
                long value = (long) row[2];
                db.sql("""
                        INSERT INTO business_stock(business_id,player_id,item_code,source_id,qty,unit_value,delivered_at,business_operation_id)
                        VALUES(?,?,?,?,1,?,?,?)
                        """).params(profile.id(), playerId, "FISH:" + row[0], fishId, value, Timestamp.from(now), operation).update();
                total += value;
                lines.add(Map.of("fishId", fishId, "name", row[1], "unitValue", value));
            }
            for (CropLine line : cropsIn) {
                if (crops == null || farmInventory == null || !crops.hasItem(line.itemCode()))
                    throw new ApiProblem(422, "BUSINESS_STOCK_WRONG_ITEM", "납품할 수 없는 물건이에요.");
                var def = crops.itemDefinition(line.itemCode());
                if (def.role() != CropCatalog.ItemRole.CROP && def.role() != CropCatalog.ItemRole.RARE)
                    throw new ApiProblem(422, "BUSINESS_STOCK_WRONG_ITEM", "작물만 납품할 수 있어요.");
                int harvested = harvestedLeft(playerId, line.itemCode());
                if (harvested < line.quantity())
                    throw new ApiProblem(422, "BUSINESS_STOCK_NOT_HARVESTED", "직접 수확한 작물만 납품할 수 있어요.",
                            Map.of("itemCode", line.itemCode(), "needed", line.quantity(), "available", Math.max(0, harvested)));
                long unit = crops.sellPrice(line.itemCode());
                UUID stockId = UUID.randomUUID();
                farmInventory.consume(playerId, line.itemCode(), line.quantity(), "BUSINESS_STOCK_IN", stockId, operation);
                db.sql("""
                        INSERT INTO business_stock(id,business_id,player_id,item_code,qty,unit_value,delivered_at,business_operation_id)
                        VALUES(?,?,?,?,?,?,?,?)
                        """).params(stockId, profile.id(), playerId, line.itemCode(), line.quantity(), unit, Timestamp.from(now), operation).update();
                total += unit * line.quantity();
                lines.add(Map.of("itemCode", line.itemCode(), "name", def.name(), "quantity", line.quantity(), "unitValue", unit));
            }
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("delivered", lines);
            body.put("units", units);
            body.put("stockValue", total);
            body.put("stockUnits", held + units);
            return body;
        });
    }

    /** 손님 응대 미니 이벤트 (이번 주 미션에 CUSTOMER 가 있을 때): 주문 설명에 맞는 보기를 고른다. 주 3번까지 시도. */
    @Transactional
    public BusinessOperations.Result serveCustomer(UUID playerId, String choice, String key, Instant now) {
        if (choice == null || choice.isBlank() || choice.length() > 60)
            throw new ApiProblem(400, "BUSINESS_CUSTOMER_CHOICE", "보기를 골라 주세요.");
        lock(playerId);
        requireV2();
        LocalDate week = UpkeepService.weekStart(now);
        return operations.execute(playerId, "BUSINESS_CUSTOMER", key, "business:customer:v1:" + week + ":" + choice, 200, operation -> {
            Profile profile = requireActive(playerId);
            if (BusinessV2Rules.weeklyMissions(profile.sector(), profile.id(), week).stream().noneMatch(m -> m == BusinessV2Rules.CUSTOMER))
                throw new ApiProblem(409, "BUSINESS_CUSTOMER_NOT_THIS_WEEK", "이번 주에는 손님 응대 미션이 없어요.");
            missions(playerId, profile, week, now);
            var row = db.sql("SELECT progress,attempts FROM business_missions WHERE business_id=? AND week_start=? AND code='CUSTOMER' FOR UPDATE")
                    .params(profile.id(), Date.valueOf(week)).query((rs, n) -> new int[] { rs.getInt(1), rs.getInt(2) }).single();
            if (row[0] >= 1) throw new ApiProblem(409, "BUSINESS_CUSTOMER_DONE", "이번 주 손님 응대는 이미 마쳤어요.");
            if (row[1] >= BusinessV2Rules.CUSTOMER_ATTEMPTS)
                throw new ApiProblem(409, "BUSINESS_CUSTOMER_NO_ATTEMPTS", "이번 주 손님 응대 기회를 다 썼어요.");
            boolean correct = BusinessV2Rules.customerOrder(profile.sector(), profile.id(), week).answer().equals(choice);
            db.sql("""
                    UPDATE business_missions SET attempts=attempts+1, progress=CASE WHEN ? THEN 1 ELSE progress END,
                           done_at=CASE WHEN ? THEN ? ELSE done_at END
                     WHERE business_id=? AND week_start=? AND code='CUSTOMER'
                    """).params(correct, correct, Timestamp.from(now), profile.id(), Date.valueOf(week)).update();
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("correct", correct);
            body.put("attemptsLeft", BusinessV2Rules.CUSTOMER_ATTEMPTS - row[1] - 1);
            return body;
        });
    }

    /**
     * 홍보 전단 인쇄 (13번 5장 · 10장 #9): 100냥 → 평판 +2, 한국시간 주마다 3번. 금액 · 평판은 서버 값.
     * 평판이 이미 최고면 409 (돈만 나가지 않게), 주 3번을 넘으면 409, 잔액 부족 422. 같은 키 재전송 = 같은 응답 (차감 1번).
     */
    @Transactional
    public BusinessOperations.Result printFlyer(UUID playerId, String key, Instant now) {
        lock(playerId);
        requireV2();
        LocalDate week = UpkeepService.weekStart(now);
        return operations.execute(playerId, "BUSINESS_FLYER", key, "business:flyer:v1:" + week, 200, operation -> {
            Profile profile = requireActive(playerId);
            int used = flyersPrinted(profile.id(), week);
            if (used >= BusinessV2Rules.FLYER_PRINTS_PER_WEEK)
                throw new ApiProblem(409, "BUSINESS_FLYER_WEEKLY_LIMIT", "이번 주 전단은 다 인쇄했어요. 다음 주에 다시 와 주세요.",
                        Map.of("limit", BusinessV2Rules.FLYER_PRINTS_PER_WEEK));
            int rep = BusinessV2Rules.clampReputation(profile.reputation() + BusinessV2Rules.FLYER_PRINT_REPUTATION);
            if (rep == profile.reputation())
                throw new ApiProblem(409, "BUSINESS_REPUTATION_MAX", "평판이 이미 최고예요.");
            long after = ledger.debit(playerId, BusinessV2Rules.FLYER_PRINT_PRICE, CoinReasonType.BUSINESS_PROMOTION, profile.id(), operation,
                    CoinLegType.PRIMARY);
            db.sql("UPDATE business_profiles SET reputation=? WHERE id=?").params(rep, profile.id()).update();
            db.sql("INSERT INTO business_reputation_events(business_id,reason,delta,reputation_after,created_at) VALUES(?,'FLYER_PRINT',?,?,?)")
                    .params(profile.id(), rep - profile.reputation(), rep, Timestamp.from(now)).update();
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("price", BusinessV2Rules.FLYER_PRINT_PRICE);
            body.put("reputation", rep);
            body.put("printsLeft", BusinessV2Rules.FLYER_PRINTS_PER_WEEK - used - 1);
            body.put("coinBalance", after);
            return body;
        });
    }

    private int flyersPrinted(UUID businessId, LocalDate week) {
        Instant from = week.atStartOfDay(ZoneId.of("Asia/Seoul")).toInstant();
        return db.sql("SELECT count(*)::int FROM business_reputation_events WHERE business_id=? AND reason='FLYER_PRINT' AND created_at>=?")
                .params(businessId, Timestamp.from(from)).query(Integer.class).single();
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
        return calc(playerId, profile, now).preview();
    }

    private Calc calc(UUID playerId, Profile profile, Instant now) {
        LocalDate week = UpkeepService.weekStart(now);
        Instant from = db.sql("SELECT max(period_end) FROM business_settlements WHERE business_id=?").param(profile.id())
                .query(Timestamp.class).optional().map(Timestamp::toInstant).orElse(profile.registeredAt());
        // 4-3: 정산 구간은 최대 7일 — 밀린 주의 매출 · 납품은 쌓이지 않는다
        if (v2 && from.isBefore(now.minus(BusinessV2Rules.MAX_PERIOD))) from = now.minus(BusinessV2Rules.MAX_PERIOD);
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
        boolean stockSector = sector == BusinessSector.FISHERY || sector == BusinessSector.AGRI;
        if (v2 && stockSector) // 납품도 직접 생산 기록 — 시장에 팔지 않고 창고에 넣은 것도 계약 건수로 센다
            sales += db.sql("SELECT COALESCE(SUM(qty),0)::int FROM business_stock WHERE business_id=? AND delivered_at > ? AND delivered_at <= ?")
                    .params(profile.id(), Timestamp.from(from), Timestamp.from(now)).query(Integer.class).single();
        boolean met = sales >= sector.contractTarget;
        if (!v2)
            return new Calc(new Preview(week, from, sales, sector.contractTarget, met, inventory(playerId, sector),
                    withDevelopmentBonus(playerId, sector.settle(revenue, met, assetValue, taxV2), false, profile.equipmentLevel()),
                    settled, false, false, 0), List.of());

        boolean missionsDone = missions(playerId, profile, week, now).stream().filter(m -> Boolean.TRUE.equals(m.get("done"))).count()
                >= BusinessV2Rules.MISSIONS_PER_WEEK;
        var site = site(playerId, profile);
        int cap = BusinessV2Rules.salesCap(profile.equipmentLevel(), profile.reputation(),
                site == null ? BusinessV2Rules.STALL_BPS : site.salesBps(), missionsDone);
        List<SaleLine> lines = new ArrayList<>();
        int units = 0, stockLeft = 0;
        long stockValue = 0, markup = 0;
        if (stockSector) {
            // 값이 높은 것부터 판매 상한까지. 14일 지난 재고는 폐기 (값 0)
            List<StockRow> rows = new ArrayList<>(stockRows(profile.id()));
            rows.sort(Comparator.comparingLong((StockRow r) -> -BusinessV2Rules.unitValueAt(r.unitValue(), r.deliveredAt(), now))
                    .thenComparing(StockRow::deliveredAt));
            int left = cap;
            for (StockRow r : rows) {
                if (BusinessV2Rules.expired(r.deliveredAt(), now)) {
                    lines.add(new SaleLine(r.id(), 0, r.remaining(), 0));
                    continue;
                }
                long unit = BusinessV2Rules.unitValueAt(r.unitValue(), r.deliveredAt(), now);
                int sell = Math.min(left, r.remaining());
                if (sell > 0) {
                    lines.add(new SaleLine(r.id(), sell, 0, unit));
                    left -= sell;
                    units += sell;
                    stockValue += unit * sell;
                }
                stockLeft += r.remaining() - sell;
            }
            markup = BusinessV2Rules.markup(stockValue);
        } else if (sector == BusinessSector.MOTORSPORT) {
            // 정상 완주 1회 = 스폰서 계약 1칸 (판매 상한까지)
            units = Math.min(cap, sales);
            markup = units * BusinessV2Rules.SPONSOR_SLOT_FEE;
        }
        LocalDate lastWeek = db.sql("SELECT max(week_start) FROM business_settlements WHERE business_id=?").param(profile.id())
                .query(Date.class).optional().map(Date::toLocalDate).orElse(UpkeepService.weekStart(profile.registeredAt()));
        int skipped = (int) Math.max(0, java.time.temporal.ChronoUnit.WEEKS.between(lastWeek, week) - 1);
        var statement = BusinessV2Rules.settle(sector, revenue, met, assetValue, taxV2, units, stockValue, markup,
                profile.equipmentLevel(), cap);
        statement = withDevelopmentBonus(playerId, statement, true, profile.equipmentLevel());
        return new Calc(new Preview(week, from, sales, sector.contractTarget, met, stockSector ? stockLeft : inventory(playerId, sector),
                statement, settled, true, missionsDone, skipped), lines);
    }

    // ---------------------------------------------------------------- v2 내부

    private BusinessSector.Statement withDevelopmentBonus(UUID player, BusinessSector.Statement statement, boolean capped, int level) {
        long bonus = com.ssafy.seoulisland.economy.DevelopmentIncomeBonus.apply(db, player, CoinReasonType.BUSINESS_SETTLEMENT,
                statement.coinDelta()) - statement.coinDelta();
        if (bonus == 0) return statement;
        long madeProfit = statement.netProfit() - (taxV2 ? 0 : statement.revenue());
        long room = capped ? Math.max(0, BusinessV2Rules.profitCap(level) - madeProfit) : bonus;
        long paid = Math.min(bonus, room);
        return new BusinessSector.Statement(statement.revenue(), Math.addExact(statement.bonus(), bonus), statement.operatingCost(),
                statement.penalty(), statement.tax(), Math.addExact(statement.netProfit(), paid), Math.addExact(statement.coinDelta(), paid),
                statement.stockSold(), statement.stockValue(), statement.markup(), statement.packagingCost(),
                Math.addExact(statement.profitCapCut(), bonus - paid), statement.salesCap());
    }

    private record StockRow(UUID id, String itemCode, int remaining, long unitValue, Instant deliveredAt) {}

    private List<StockRow> stockRows(UUID businessId) {
        return db.sql("""
                SELECT id,item_code,qty-sold_qty-discarded_qty,unit_value,delivered_at FROM business_stock
                 WHERE business_id=? AND qty-sold_qty-discarded_qty>0 ORDER BY delivered_at,id
                """).param(businessId).query((rs, n) -> new StockRow(rs.getObject(1, UUID.class), rs.getString(2), rs.getInt(3),
                        rs.getLong(4), rs.getTimestamp(5).toInstant())).list();
    }

    /** 사업장이 아직 자격이 있으면 그 사업장, 아니면 null (노점). */
    private BusinessSiteProvider.Site site(UUID playerId, Profile profile) {
        if (profile.sitePropertyId() == null) return null;
        return sites.eligibleSites(playerId).stream().filter(x -> profile.sitePropertyId().equals(x.propertyId())).findFirst().orElse(null);
    }

    /**
     * 수확 기록으로 들어와 아직 남은 작물 수 = 수확(+) + 모든 사용(−). 다른 경로(마켓 · 관리자)로 들어온 것은 더하지 않아
     * 그만큼은 납품할 수 없다 (쓴 것을 수확분에서 먼저 뺀다 — 보수적).
     */
    private int harvestedLeft(UUID playerId, String itemCode) {
        return db.sql("""
                SELECT COALESCE(SUM(t.quantity_delta) FILTER (WHERE t.reason_type='FARM_HARVEST' OR t.quantity_delta < 0),0)::int
                  FROM item_transactions t JOIN item_definitions d ON d.id=t.item_definition_id
                 WHERE t.player_id=? AND d.code=?
                """).params(playerId, itemCode).query(Integer.class).single();
    }

    /** 납품할 수 있는 것: 수산 = 가방의 내 생선, 농산 = 수확한 작물 (수량 = min(가진 수, 수확분)). */
    private Map<String, Object> deliverable(UUID playerId, BusinessSector sector) {
        if (sector == BusinessSector.FISHERY)
            return Map.of("fish", db.sql("""
                    SELECT f.id, s.name, f.length_cm, s.base_price, s.cm_divisor, f.sale_price FROM sea_fish_catches f
                      JOIN fish_species s ON s.code=f.species_code
                     WHERE f.player_id=? AND f.status='OWNED' ORDER BY f.caught_at DESC LIMIT 100
                    """).param(playerId).query((rs, n) -> Map.of("id", rs.getObject(1, UUID.class), "name", rs.getString(2),
                            "lengthCm", rs.getInt(3), "unitValue", rs.getObject(6) != null ? rs.getLong(6)
                                    : FishPricing.price(rs.getLong(4), rs.getInt(3), rs.getBigDecimal(5)))).list());
        if (sector == BusinessSector.AGRI && crops != null && farmInventory != null) {
            var held = farmInventory.quantities(playerId);
            List<Map<String, Object>> out = new ArrayList<>();
            for (var def : crops.itemDefinitions()) {
                if (def.role() != CropCatalog.ItemRole.CROP && def.role() != CropCatalog.ItemRole.RARE) continue;
                int qty = held.getOrDefault(def.code(), 0);
                if (qty <= 0) continue;
                out.add(Map.of("itemCode", def.code(), "name", def.name(), "quantity", qty,
                        "deliverable", Math.max(0, Math.min(qty, harvestedLeft(playerId, def.code()))), "unitValue", def.basePrice()));
            }
            return Map.of("crops", out);
        }
        return Map.of();
    }

    /** 이번 주 미션 (서버가 고른 2개). 진행은 서버 기록으로만 다시 센다 — 손님 응대만 전용 API 가 채운다. */
    private List<Map<String, Object>> missions(UUID playerId, Profile profile, LocalDate week, Instant now) {
        Instant start = week.atStartOfDay(KST).toInstant(), end = start.plus(Duration.ofDays(7));
        List<Map<String, Object>> out = new ArrayList<>();
        for (var def : BusinessV2Rules.weeklyMissions(profile.sector(), profile.id(), week)) {
            db.sql("INSERT INTO business_missions(business_id,week_start,code,target) VALUES(?,?,?,?) ON CONFLICT DO NOTHING")
                    .params(profile.id(), Date.valueOf(week), def.code(), def.target()).update();
            Integer counted = switch (def.code()) {
                case "DELIVER" -> db.sql("SELECT COALESCE(SUM(qty),0)::int FROM business_stock WHERE business_id=? AND delivered_at >= ? AND delivered_at < ?")
                        .params(profile.id(), Timestamp.from(start), Timestamp.from(end)).query(Integer.class).single();
                case "SPONSOR_RACES" -> db.sql("""
                        SELECT count(*)::int FROM income_events
                         WHERE player_id=? AND content_key IN ('KART','RACING') AND created_at >= ? AND created_at < ?
                        """).params(playerId, Timestamp.from(start), Timestamp.from(end)).query(Integer.class).single();
                case "UPKEEP" -> db.sql("SELECT count(*)::int FROM upkeep_settlements WHERE player_id=? AND week_start=? AND homes>0")
                        .params(playerId, Date.valueOf(week)).query(Integer.class).single();
                case "FLYER" -> db.sql("""
                        SELECT count(DISTINCT r.checkpoint_id)::int FROM quest_run_checkpoints r JOIN quest_runs q ON q.id=r.quest_run_id
                         WHERE q.player_id=? AND r.reached_at >= ? AND r.reached_at < ?
                        """).params(playerId, Timestamp.from(start), Timestamp.from(end)).query(Integer.class).single();
                default -> null;
            };
            if (counted != null)
                db.sql("""
                        UPDATE business_missions SET progress=?, done_at=CASE WHEN ? >= target THEN COALESCE(done_at, ?) ELSE NULL END
                         WHERE business_id=? AND week_start=? AND code=? AND progress IS DISTINCT FROM ?
                        """).params(counted, counted, Timestamp.from(now), profile.id(), Date.valueOf(week), def.code(), counted).update();
            var row = db.sql("SELECT progress,target,attempts FROM business_missions WHERE business_id=? AND week_start=? AND code=?")
                    .params(profile.id(), Date.valueOf(week), def.code())
                    .query((rs, n) -> new int[] { rs.getInt(1), rs.getInt(2), rs.getInt(3) }).single();
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("code", def.code());
            m.put("label", def.label());
            m.put("progress", Math.min(row[0], row[1]));
            m.put("target", row[1]);
            m.put("done", row[0] >= row[1]);
            if ("CUSTOMER".equals(def.code())) m.put("attemptsLeft", Math.max(0, BusinessV2Rules.CUSTOMER_ATTEMPTS - row[2]));
            out.add(m);
        }
        return out;
    }

    private void requireV2() {
        if (!v2) throw new ApiProblem(409, "BUSINESS_V2_DISABLED", "지금은 사업 운영 기능을 쓸 수 없어요.");
    }

    private Profile requireActive(UUID playerId) {
        return active(playerId).orElseThrow(() -> new ApiProblem(409, "NO_BUSINESS", "운영 중인 사업이 없어요. 먼저 업종을 골라 등록해 주세요."));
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
        return db.sql("""
                SELECT id,sector,registered_at,registration_fee,equipment_level,reputation,site_property_id,investment_total
                  FROM business_profiles WHERE player_id=? AND status='ACTIVE'
                """).param(playerId).query((rs, n) -> new Profile(rs.getObject(1, UUID.class), BusinessSector.valueOf(rs.getString(2)),
                        rs.getTimestamp(3).toInstant(), rs.getLong(4), rs.getInt(5), rs.getInt(6), rs.getObject(7, UUID.class),
                        rs.getLong(8))).optional();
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
