package com.ssafy.seoulisland.npc;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.economy.CoinReasonType;
import com.ssafy.seoulisland.economy.DailyActiveIncomeSoftCap;
import com.ssafy.seoulisland.economy.IncomeFatigue;
import com.ssafy.seoulisland.economy.IncomeSource;
import com.ssafy.seoulisland.farm.FarmInventory;
import com.ssafy.seoulisland.mvp.CustomizationCatalog;

/**
 * {@code npc_requests} · {@code npc_gifts} 저장소 (설계 14-2 11단계). 냥 · 작물은 기존 경제 경로 ({@link FarmInventory}: players 잔액 +
 * coin_transactions {@code QUEST_REWARD} · item_transactions) — 금액은 서버 데이터로만 정하고 화면은 보내지 않는다.
 * 끝낼 때 players 줄을 먼저 잠근다 (다른 경제 쓰기와 같은 잠금 순서) · 같은 부탁 줄은 한 번만 done (멱등).
 * 선물은 회원 꾸미기 재고 ({@code customization_stock}, 가구는 하나씩 늘어남 — 레이싱 보상과 같은 규칙)
 */
@Component
class NpcRequestRows implements NpcRequestStore {

    static final String OPERATION_TYPE = "NPC_REQUEST", ITEM_REASON = "NPC_REQUEST";

    private final JdbcClient db;
    private final FarmInventory inventory;
    private final CustomizationCatalog catalog;
    private final IncomeFatigue income;
    private final DailyActiveIncomeSoftCap softCap;

    NpcRequestRows(JdbcClient db, FarmInventory inventory, CustomizationCatalog catalog, IncomeFatigue income,
            DailyActiveIncomeSoftCap softCap) {
        this.db = db;
        this.softCap = softCap;
        this.income = income;
        this.inventory = inventory;
        this.catalog = catalog;
    }

    @Override
    public Row current(UUID player, String npc, long day, Instant since) {
        return db.sql("""
                SELECT * FROM npc_requests WHERE player_id = ? AND npc_code = ?
                  AND ((state <> 'done' AND asked_at >= ?) OR island_day = ?)
                ORDER BY (state <> 'done' AND asked_at >= ?) DESC, asked_at DESC LIMIT 1""")
                .params(player, npc, Timestamp.from(since), day, Timestamp.from(since)).query(NpcRequestRows::row).optional().orElse(null);
    }

    @Override
    public List<Row> openOf(UUID player, Instant since) {
        return db.sql("SELECT * FROM npc_requests WHERE player_id = ? AND state <> 'done' AND asked_at >= ? ORDER BY asked_at")
                .params(player, Timestamp.from(since)).query(NpcRequestRows::row).list();
    }

    @Override
    public boolean open(UUID player, String npc, long day, NpcRequests.Request r, Instant now) {
        return db.sql("""
                INSERT INTO npc_requests (player_id, npc_code, island_day, request_id, kind, goal, asked_at)
                VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING""")
                .params(player, npc, day, npc + "." + r.id(), r.kind(), r.goal(), Timestamp.from(now)).update() > 0;
    }

    @Override
    public List<String> progress(UUID player, String kind, String goal, String npc, Instant since) {
        return db.sql("""
                UPDATE npc_requests SET state = 'ready'
                 WHERE player_id = ? AND state = 'open' AND kind = ? AND goal = ? AND asked_at >= ? AND (?::text IS NULL OR npc_code = ?)
                RETURNING npc_code""")
                .params(player, kind, goal, Timestamp.from(since), npc, npc).query(String.class).list();
    }

    @Override
    @Transactional
    public Paid finish(UUID player, Row row, int bells, int dayCap, Instant since, Instant now) {
        db.sql("SELECT id FROM players WHERE id = ? FOR UPDATE").param(player).query(UUID.class).single();
        Row cur = db.sql("SELECT * FROM npc_requests WHERE id = ? AND player_id = ? FOR UPDATE").params(row.id(), player)
                .query(NpcRequestRows::row).optional().orElse(null);
        boolean deliver = cur != null && NpcRequests.DELIVER.equals(cur.kind());
        if (cur == null || cur.done() || !(READY.equals(cur.state()) || deliver)) {
            return null;
        }
        UUID op = UUID.randomUUID();
        db.sql("""
                INSERT INTO business_operations(id, actor_player_id, operation_type, idempotency_key, request_hash, status, created_at)
                VALUES (?, ?, ?, ?, ?, 'COMMITTED', ?)""")
                .params(op, player, OPERATION_TYPE, "npc-request:" + cur.id(), "0".repeat(64), Timestamp.from(now)).update();
        if (deliver) {
            inventory.consume(player, cur.goal(), 1, ITEM_REASON, cur.id(), op); // 모자라면 422 → 이 트랜잭션은 되돌아감
        }
        int earned = db.sql("SELECT COALESCE(SUM(bells), 0) FROM npc_requests WHERE player_id = ? AND state = 'done' AND done_at >= ?")
                .params(player, Timestamp.from(since)).query(Integer.class).single();
        long reward = com.ssafy.seoulisland.economy.DevelopmentIncomeBonus.apply(db, player, CoinReasonType.QUEST_REWARD, bells);
        int capped = (int) Math.min(reward, Math.max(0, dayCap - earned));
        // 하루 전체 활동 수입 소프트캡 (13번 10장 #4): 오늘 활동 수입 6,000 을 넘은 부분은 50%. bells 에는 실제 지급을 남긴다
        int pay = (int) softCap.apply(player, capped, now);
        db.sql("UPDATE npc_requests SET state = 'done', bells = ?, done_at = ? WHERE id = ?").params(pay, Timestamp.from(now), cur.id()).update();
        long balance = inventory.credit(player, pay, CoinReasonType.QUEST_REWARD.name(), cur.id(), op);
        // 수입 원장 (13번 9-3): 관리자 수입 표 · 사업 · 1막 판정이 주민 부탁도 보게. 반복 감소 없음, 기준 = 부탁 금액 · 지급 = 하루 한도 뒤
        income.record(player, IncomeSource.NPC_REQUEST, reward, pay, IncomeFatigue.FULL_BPS, now);
        return new Paid(pay, balance);
    }

    @Override
    @Transactional
    public void abandon(UUID player, UUID requestId) {
        // 완료와 같은 잠금 순서: 포기와 보상 지급 중 한 쪽만 먼저 실행된다.
        db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(player).query(UUID.class).single();
        db.sql("DELETE FROM npc_requests WHERE id=? AND player_id=? AND state IN ('open','ready')")
                .params(requestId,player).update();
    }

    @Override
    public long duplicateRewards(Instant since) {
        return db.sql("""
                SELECT count(*) FROM (
                    SELECT t.reason_id FROM coin_transactions t JOIN npc_requests r ON r.id = t.reason_id
                    WHERE t.reason_type = 'QUEST_REWARD' AND t.created_at >= ?
                    GROUP BY t.reason_id HAVING count(*) > 1) d""")
                .param(Timestamp.from(since)).query(Long.class).single();
    }

    @Override
    public boolean gifted(UUID player, String npc) {
        return db.sql("SELECT EXISTS(SELECT 1 FROM npc_gifts WHERE player_id = ? AND npc_code = ?)").params(player, npc)
                .query(Boolean.class).single();
    }

    @Override
    @Transactional
    public boolean gift(UUID player, String npc, String item) {
        boolean furniture = "furniture".equals(catalog.item(item).path("kind").asString());
        if (db.sql("INSERT INTO npc_gifts (player_id, npc_code, item_code) VALUES (?, ?, ?) ON CONFLICT DO NOTHING")
                .params(player, npc, item).update() == 0) {
            return false;
        }
        db.sql(furniture
                ? "INSERT INTO customization_stock(player_id, item_code, quantity) VALUES (?, ?, 1) ON CONFLICT (player_id, item_code) DO UPDATE SET quantity = customization_stock.quantity + 1"
                : "INSERT INTO customization_stock(player_id, item_code, quantity) VALUES (?, ?, 1) ON CONFLICT DO NOTHING")
                .params(player, item).update();
        return true;
    }

    private static Row row(ResultSet rs, int i) throws SQLException {
        String full = rs.getString("request_id");
        return new Row(rs.getObject("id", UUID.class), rs.getString("npc_code"), rs.getLong("island_day"),
                full.substring(full.indexOf('.') + 1), rs.getString("kind"), rs.getString("goal"), rs.getString("state"),
                rs.getInt("bells"), rs.getTimestamp("asked_at").toInstant());
    }
}
