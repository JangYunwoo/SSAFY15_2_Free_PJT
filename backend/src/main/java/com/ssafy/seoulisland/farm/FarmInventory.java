package com.ssafy.seoulisland.farm;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 텃밭 아이템(씨앗 · 작물)과 냥 원장. 호출자는 같은 트랜잭션에서 players 행을 먼저 잠그고
 * {@link com.ssafy.seoulisland.mvp.BusinessOperations} 작업(op) 안에서 부른다.
 *
 * <p>씨앗 · 작물 item_definitions 는 처음 지급할 때 {@code ON CONFLICT(code) DO NOTHING}으로 넣는다 (가구 구매와 같은 방식).
 * 퀘스트 · 부동산의 인벤토리 코드는 각 담당 패키지에 그대로 둔다 (공용 추출은 TODO).
 */
@Component
public class FarmInventory {
    private final JdbcClient db;
    private final CropCatalog catalog;

    public FarmInventory(JdbcClient db, CropCatalog catalog) { this.db = db; this.catalog = catalog; }

    /** 콘텐츠별 수입 원장 (없으면 건너뜀). 작물 판매는 피로도 대상이 아니고 기록만 남겨 다른 콘텐츠 연속을 끊는다. */
    private com.ssafy.seoulisland.economy.IncomeFatigue income;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void incomeFatigue(com.ssafy.seoulisland.economy.IncomeFatigue income) { this.income = income; }

    /** 아이템을 준다. @return 지급 뒤 수량 */
    public int grant(UUID p, String itemCode, int quantity, String reason, UUID reasonId, UUID op) {
        UUID definition = definition(itemCode);
        int after = db.sql("""
            INSERT INTO inventory_stacks(player_id,item_definition_id,quantity) VALUES(?,?,?)
            ON CONFLICT(player_id,item_definition_id)
            DO UPDATE SET quantity=inventory_stacks.quantity+EXCLUDED.quantity,row_version=inventory_stacks.row_version+1
            RETURNING quantity
            """).params(p, definition, quantity).query(Integer.class).single();
        ledger(p, definition, quantity, reason, reasonId, op);
        return after;
    }

    /** 아이템을 쓴다. 쓸 수 있는 수량(전체 − 예약)이 모자라면 422 INSUFFICIENT_ITEM. @return 쓴 뒤 수량 */
    public int consume(UUID p, String itemCode, int quantity, String reason, UUID reasonId, UUID op) {
        UUID definition = definition(itemCode);
        var stack = db.sql("SELECT quantity,reserved_quantity FROM inventory_stacks WHERE player_id=? AND item_definition_id=? FOR UPDATE")
                .params(p, definition).query((rs, i) -> new int[] {rs.getInt(1), rs.getInt(2)}).optional();
        int usable = stack.map(s -> s[0] - s[1]).orElse(0);
        if (usable < quantity)
            throw new ApiProblem(422, "INSUFFICIENT_ITEM", "가진 수량이 모자라요.", Map.of("itemCode", itemCode, "needed", quantity, "available", usable));
        int after = db.sql("UPDATE inventory_stacks SET quantity=quantity-?,row_version=row_version+1 WHERE player_id=? AND item_definition_id=? RETURNING quantity")
                .params(quantity, p, definition).query(Integer.class).single();
        ledger(p, definition, -quantity, reason, reasonId, op);
        return after;
    }

    /** 냥을 쓴다. 모자라면 422 INSUFFICIENT_COIN (가구 구매와 같은 응답). @return 쓴 뒤 잔액 */
    public long debit(UUID p, long amount, String reason, UUID reasonId, UUID op) {
        long balance = db.sql("SELECT coin_balance FROM players WHERE id=?").param(p).query(Long.class).single();
        if (balance < amount)
            throw new ApiProblem(422, "INSUFFICIENT_COIN", "냥이 모자랍니다.", Map.of("price", amount, "coinBalance", balance));
        return coins(p, -amount, reason, reasonId, op);
    }

    /** 냥을 준다. 0 이면 원장을 남기지 않는다. @return 받은 뒤 잔액 */
    public long credit(UUID p, long amount, String reason, UUID reasonId, UUID op) {
        return credit(p, amount, amount, reason, reasonId, op);
    }

    /**
     * 판매 수입: 기준 금액(base, 제값)과 실제 지급(paid, 하루 한도 · 소프트캡 뒤)을 따로 받는다. 수입 원장에는 둘 다 남고
     * 냥 원장에는 paid 만. paid 가 0 이면 냥 원장을 남기지 않는다. @return 받은 뒤 잔액
     */
    public long credit(UUID p, long base, long paid, String reason, UUID reasonId, UUID op) {
        // 시장 부스 판매도 수입 원장에 남긴다: 작물 = 농사, 생선 = 낚시 (2번작업 5단계)
        com.ssafy.seoulisland.economy.IncomeSource source = "FARM_CROP_SELL".equals(reason) ? com.ssafy.seoulisland.economy.IncomeSource.FARMING
                : "FISH_SALE".equals(reason) ? com.ssafy.seoulisland.economy.IncomeSource.FISHING : null;
        if (income != null && base > 0 && source != null)
            income.record(p, source, base, paid, com.ssafy.seoulisland.economy.IncomeFatigue.FULL_BPS, java.time.Instant.now());
        if (paid == 0) return db.sql("SELECT coin_balance FROM players WHERE id=?").param(p).query(Long.class).single();
        return coins(p, paid, reason, reasonId, op);
    }

    /** 카탈로그에 있는 텃밭 아이템의 지금 수량 (없으면 0). */
    public Map<String, Integer> quantities(UUID p) {
        Map<String, Integer> out = new LinkedHashMap<>();
        for (var def : catalog.itemDefinitions()) out.put(def.code(), 0);
        List<String> codes = List.copyOf(out.keySet());
        db.sql("""
            SELECT d.code,s.quantity FROM inventory_stacks s JOIN item_definitions d ON d.id=s.item_definition_id
            WHERE s.player_id=:p AND d.code IN (:codes)
            """).param("p", p).param("codes", codes)
            .query((rs, i) -> Map.entry(rs.getString(1), rs.getInt(2))).list()
            .forEach(e -> out.put(e.getKey(), e.getValue()));
        return out;
    }

    private long coins(UUID p, long delta, String reason, UUID reasonId, UUID op) {
        long after = db.sql("UPDATE players SET coin_balance=coin_balance+?,row_version=row_version+1,updated_at=now() WHERE id=? RETURNING coin_balance")
                .params(delta, p).query(Long.class).single();
        db.sql("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id) VALUES(?,?,?,?,?,?,?)")
                .params(UUID.randomUUID(), p, delta, after, reason, reasonId, op).update();
        return after;
    }

    private void ledger(UUID p, UUID definition, int delta, String reason, UUID reasonId, UUID op) {
        db.sql("INSERT INTO item_transactions(player_id,item_definition_id,quantity_delta,reason_type,reason_id,business_operation_id) VALUES(?,?,?,?,?,?)")
                .params(p, definition, delta, reason, reasonId, op).update();
    }

    private UUID definition(String itemCode) {
        // 텃밭 카탈로그 밖의 아이템(꽃다발 등)은 마이그레이션으로 넣어 둔 정의를 그대로 쓴다
        if (!catalog.hasItem(itemCode))
            return db.sql("SELECT id FROM item_definitions WHERE code=?").param(itemCode).query(UUID.class).optional()
                    .orElseThrow(() -> new IllegalArgumentException("unknown item: " + itemCode));
        var def = catalog.itemDefinition(itemCode);
        db.sql("""
            INSERT INTO item_definitions(code,name,item_type,base_price,stackable,tradable)
            VALUES(?,?,'RESOURCE',?,TRUE,FALSE) ON CONFLICT(code) DO NOTHING
            """).params(def.code(), def.name(), def.basePrice()).update();
        return db.sql("SELECT id FROM item_definitions WHERE code=?").param(itemCode).query(UUID.class).single();
    }
}
