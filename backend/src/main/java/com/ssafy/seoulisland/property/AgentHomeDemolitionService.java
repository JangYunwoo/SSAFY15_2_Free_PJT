package com.ssafy.seoulisland.property;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.economy.CoinLedger;
import com.ssafy.seoulisland.economy.CoinLegType;
import com.ssafy.seoulisland.economy.CoinReasonType;
import com.ssafy.seoulisland.loan.LoanService;
import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 에이전트 배치형 단독주택 일괄 철거 · 보상 (2026-11-13, 일회성 운영 작업).
 * 에이전트가 2호선 선로 · 장애물 위에 집을 지었다 (칸 지도가 선로 · 장애물을 몰랐음). 새 규칙을 배포한 뒤
 * 그 전에 놓인 에이전트 집을 모두(합법 자리 포함) 회수하고, 그 집에 낸 돈을 정산한다.
 *
 * <ul>
 *   <li>대상: 작업을 만들 때 확정 — 계정 종류 AI_AGENT · HOMESITE 필지 · 아직 보유(ACTIVE/SUSPENDED) · 섬에 놓인 집(home_placements).
 *       사람 집 · 아파트 · 안 놓은 집은 제외. 작업 중 새로 지은 집은 목록에 없다.</li>
 *   <li>보상 = 회수한 집에 낸 돈 (원장 기록만): PROPERTY_BUY + PROPERTY_BUILD + PROPERTY_MOVE (reason_id = 집) + SHOP_PURCHASE (reason_id = 집 안 공간).
 *       집은 회수하므로 무료 재배치가 아니다 (BURNED).</li>
 *   <li>담보 대출: 이자를 오늘까지 반영한 뒤 환급에서 먼저 갚는다 (이자 → 원금, LOAN_REPAY). 빚이 환급보다 크면 남은 빚은 탕감(FORECLOSED,
 *       압류와 같은 결과 — V20261029061652 하늘아파트 정리와 같은 규칙). 지갑에 남는 돈 = 보상 − 갚은 빚. 같은 돈을 두 번 주지 않는다.</li>
 *   <li>근거가 불명확하면(산 기록 없음 · 산 값 + 넓힌 값 ≠ 집값 · 이미 환급 기록 있음) 손대지 않고 HELD 로 보고한다.</li>
 *   <li>가구 소유는 그대로 (배치만 지움 → 다른 집에 놓을 수 있음). 수족관 물고기는 건드리지 않고 수만 적는다.</li>
 *   <li>집마다 한 트랜잭션 (회수 · 정산 · 기록). 실패하면 그 집만 되돌아가 PENDING 으로 남고 다음 실행에서 다시 한다.
 *       같은 집은 DONE 한 번뿐 (uq_agent_home_demolition_done). 커밋 뒤 섬 알림 {t:home, op:del} 로 접속 중인 화면에서도 사라진다.</li>
 * </ul>
 */
@Service
public class AgentHomeDemolitionService {
    private final JdbcClient db;
    private final TransactionTemplate tx;
    private final PropertyService properties;
    private final CoinLedger ledger;
    private final LoanService loans;

    public AgentHomeDemolitionService(JdbcClient db, TransactionTemplate tx, PropertyService properties, CoinLedger ledger, LoanService loans) {
        this.db = db; this.tx = tx; this.properties = properties; this.ledger = ledger; this.loans = loans;
    }

    /** 대상 확정: 작업을 만들고 지금 놓여 있는 에이전트 단독주택 id 를 적는다. 열린 작업이 있으면 409. */
    public Map<String, Object> create(UUID admin, String reason) {
        UUID run = UUID.randomUUID();
        tx.executeWithoutResult(s -> {
            if (db.sql("SELECT EXISTS(SELECT 1 FROM agent_home_demolition_runs WHERE finished_at IS NULL)").query(Boolean.class).single())
                throw new ApiProblem(409, "DEMOLITION_RUN_OPEN", "끝나지 않은 철거 작업이 있어요. 그 작업을 먼저 끝내 주세요.");
            db.sql("INSERT INTO agent_home_demolition_runs(id, created_by, reason) VALUES (?,?,?)").params(run, admin, reason).update();
            db.sql("""
                INSERT INTO agent_home_demolition_items(run_id, property_asset_id, owner_player_id, space_id, x, z, rot)
                SELECT ?, oa.id, oa.owner_player_id, si.id, hp.x, hp.z, hp.rot
                FROM home_placements hp
                JOIN owned_assets oa ON oa.id = hp.property_asset_id AND oa.asset_type = 'PROPERTY' AND oa.lifecycle_status IN ('ACTIVE','SUSPENDED')
                JOIN property_instances pi ON pi.owned_asset_id = oa.id AND pi.released_at IS NULL
                JOIN property_parcels pp ON pp.id = pi.parcel_id AND pp.parcel_code LIKE 'HOMESITE-%'
                JOIN players pl ON pl.id = oa.owner_player_id
                JOIN accounts a ON a.id = pl.account_id AND a.account_type = 'AI_AGENT'
                LEFT JOIN space_instances si ON si.property_asset_id = oa.id
                WHERE NOT EXISTS (SELECT 1 FROM agent_home_demolition_items d WHERE d.property_asset_id = oa.id AND d.status = 'DONE')
                """).param(run).update();
        });
        return report(run, true);
    }

    /** 실행 (또는 재실행): PENDING 인 집만 하나씩. 모두 끝나면(PENDING 0) 작업을 닫는다. */
    public Map<String, Object> execute(UUID run) {
        requireRun(run);
        List<UUID> pending = db.sql("SELECT property_asset_id FROM agent_home_demolition_items WHERE run_id=? AND status='PENDING' ORDER BY owner_player_id, property_asset_id")
                .param(run).query(UUID.class).list();
        List<Map<String, Object>> errors = new ArrayList<>();
        for (UUID home : pending) {
            try {
                tx.executeWithoutResult(s -> demolish(run, home));
            } catch (RuntimeException e) { // 그 집만 되돌아감 (PENDING 그대로) · 다음 집은 계속
                errors.add(Map.of("propertyId", home.toString(), "error", String.valueOf(e.getMessage())));
            }
        }
        if (errors.isEmpty()) tx.executeWithoutResult(s -> db.sql("""
                UPDATE agent_home_demolition_runs SET finished_at = now() WHERE id = ? AND finished_at IS NULL
                  AND NOT EXISTS (SELECT 1 FROM agent_home_demolition_items WHERE run_id = ? AND status = 'PENDING')
                """).params(run, run).update());
        Map<String, Object> out = report(run, false);
        out.put("errors", errors);
        return out;
    }

    record Paid(long buy, long build, long exterior, long decor, long refunded, long purchasePrice) {
        long gross() { return buy + build + exterior + decor; }
    }

    /** 집 한 채 (호출자 트랜잭션 안) */
    void demolish(UUID run, UUID home) {
        var item = db.sql("SELECT owner_player_id, status FROM agent_home_demolition_items WHERE run_id=? AND property_asset_id=? FOR UPDATE")
                .params(run, home).query((rs, i) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2)}).single();
        if (!"PENDING".equals(item[1])) return;
        UUID owner = (UUID) item[0];
        db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(owner).query(UUID.class).single(); // 잠금 순서: players → 부동산 (판매와 같음)
        var asset = db.sql("""
            SELECT oa.owner_player_id, pi.released_at IS NOT NULL, oa.lifecycle_status FROM owned_assets oa JOIN property_instances pi ON pi.owned_asset_id = oa.id
            WHERE oa.id=? FOR UPDATE OF oa, pi
            """).param(home).query((rs, i) -> new Object[] {rs.getObject(1, UUID.class), rs.getBoolean(2), rs.getString(3)}).optional().orElse(null);
        if (asset == null || !owner.equals(asset[0]) || (boolean) asset[1] || !List.of("ACTIVE", "SUSPENDED").contains(asset[2])) {
            finish(run, home, "SKIPPED", null, 0, 0, 0, "이미 팔렸거나 주인이 바뀐 집");
            return;
        }
        Paid paid = paid(owner, home);
        String unclear = paid.buy() <= 0 ? "산 기록(PROPERTY_BUY)이 없음"
                : paid.buy() + paid.build() != paid.purchasePrice() ? "산 값 " + paid.buy() + " + 넓힌 값 " + paid.build() + " ≠ 집값 " + paid.purchasePrice()
                : paid.refunded() > 0 ? "이미 이 집으로 환급 " + paid.refunded() + "냥 기록이 있음" : null;
        if (unclear != null) {
            finish(run, home, "HELD", paid, 0, 0, 0, unclear);
            return;
        }
        // 담보 대출: 이자를 오늘까지 → 환급에서 먼저 갚음 (이자 → 원금) → 남은 빚은 탕감
        List<UUID> collateral = db.sql("SELECT id FROM loans WHERE collateral_asset_id=? AND status='ACTIVE' ORDER BY due_at, id FOR UPDATE")
                .param(home).query(UUID.class).list();
        for (UUID loan : collateral) loans.accrueForSettlement(loan);
        long gross = paid.gross(), budget = gross, settled = 0, writtenOff = 0;
        if (gross > 0) ledger.credit(owner, gross, CoinReasonType.REFUND, home, null, CoinLegType.PRIMARY);
        for (UUID loan : collateral) {
            long[] left = db.sql("SELECT principal_left, interest_left FROM loans WHERE id=?").param(loan)
                    .query((rs, i) -> new long[] {rs.getLong(1), rs.getLong(2)}).single();
            long interest = Math.min(budget, left[1]), principal = Math.min(budget - interest, left[0]);
            budget -= interest + principal;
            if (interest + principal > 0) ledger.debit(owner, interest + principal, CoinReasonType.LOAN_REPAY, loan, null, CoinLegType.PRIMARY);
            long restPrincipal = left[0] - principal, restInterest = left[1] - interest;
            settled += interest + principal;
            writtenOff += restPrincipal + restInterest;
            if (restPrincipal == 0 && restInterest == 0)
                db.sql("UPDATE loans SET principal_left=0, interest_left=0, interest_paid=interest_paid+?, status='PAID', closed_at=now() WHERE id=?").params(interest, loan).update();
            else // 담보(집)를 회수하므로 남은 빚은 압류처럼 닫음 (탕감)
                db.sql("UPDATE loans SET principal_left=?, interest_left=?, interest_paid=interest_paid+?, status='FORECLOSED', closed_at=now() WHERE id=?")
                        .params(restPrincipal, restInterest, interest, loan).update();
        }
        int fish = db.sql("""
            SELECT count(*) FROM sea_fish_catches WHERE status='AQUARIUM' AND aquarium_space_id IN (SELECT id FROM space_instances WHERE property_asset_id=?)
            """).param(home).query(Integer.class).single();
        // 회수 (asset_transfers SALE · 상대 없음 — 송파 · 하늘아파트 정리와 같음): 보유 끝(BURNED) · 섬 위 집 내림(커밋 뒤 섬 알림) · 안에 있던 사람은 섬으로 · 가구 배치만 지움 (산 가구는 그대로)
        properties.terminate(home);
        db.sql("UPDATE space_invitations SET revoked_at=now() WHERE space_id IN (SELECT id FROM space_instances WHERE property_asset_id=?) AND revoked_at IS NULL").param(home).update();
        db.sql("UPDATE owned_assets SET tradable=FALSE WHERE id=?").param(home).update();
        db.sql("INSERT INTO asset_transfers(asset_id, from_player_id, to_player_id, transfer_type) VALUES (?,?,NULL,'SALE')").params(home, owner).update();
        db.sql("UPDATE agent_home_demolition_items SET aquarium_fish=? WHERE run_id=? AND property_asset_id=?").params(fish, run, home).update();
        finish(run, home, "DONE", paid, settled, writtenOff, gross - settled, null);
    }

    /** 그 집에 낸 돈 (원장) · 이미 받은 환급 · 지금 집값 */
    Paid paid(UUID owner, UUID home) {
        UUID space = db.sql("SELECT id FROM space_instances WHERE property_asset_id=?").param(home).query(UUID.class).optional().orElse(null);
        var sums = db.sql("""
            SELECT COALESCE(SUM(-amount) FILTER (WHERE reason_type='PROPERTY_BUY' AND reason_id=? AND amount<0), 0),
                   COALESCE(SUM(-amount) FILTER (WHERE reason_type='PROPERTY_BUILD' AND reason_id=? AND amount<0), 0),
                   COALESCE(SUM(-amount) FILTER (WHERE reason_type='PROPERTY_MOVE' AND reason_id=? AND amount<0), 0),
                   COALESCE(SUM(-amount) FILTER (WHERE reason_type='SHOP_PURCHASE' AND reason_id=? AND amount<0), 0),
                   COALESCE(SUM(amount) FILTER (WHERE reason_type='REFUND' AND reason_id IN (?, ?) AND amount>0), 0)
            FROM coin_transactions WHERE player_id=?
            """).params(home, home, home, space, home, space, owner).query((rs, i) -> new long[] {rs.getLong(1), rs.getLong(2), rs.getLong(3), rs.getLong(4), rs.getLong(5)}).single();
        long price = db.sql("SELECT purchase_price FROM property_instances WHERE owned_asset_id=?").param(home).query(Long.class).single();
        return new Paid(sums[0], sums[1], sums[2], sums[3], sums[4], price);
    }

    private void finish(UUID run, UUID home, String status, Paid p, long settled, long writtenOff, long cash, String hold) {
        db.sql("""
            UPDATE agent_home_demolition_items SET status=?, paid_buy=?, paid_build=?, paid_exterior=?, paid_decor=?, gross_refund=?,
                debt_settled=?, debt_written_off=?, cash_refund=?, hold_reason=?, processed_at=now()
            WHERE run_id=? AND property_asset_id=?
            """).params(status, p == null ? null : p.buy(), p == null ? null : p.build(), p == null ? null : p.exterior(), p == null ? null : p.decor(),
                p == null ? null : p.gross(), settled, writtenOff, "DONE".equals(status) ? cash : 0, hold, run, home).update();
    }

    private void requireRun(UUID run) {
        if (!db.sql("SELECT EXISTS(SELECT 1 FROM agent_home_demolition_runs WHERE id=?)").param(run).query(Boolean.class).single())
            throw new ApiProblem(404, "NOT_FOUND", "철거 작업을 찾을 수 없어요.");
    }

    /** 작업 보고: 건수 · 금액 합 · 집마다 (preview=true 면 아직 안 한 집의 예상 금액도 원장에서 계산해 보여 줌) */
    public Map<String, Object> report(UUID run, boolean preview) {
        requireRun(run);
        var rows = db.sql("""
            SELECT i.property_asset_id, i.owner_player_id, pl.nickname, i.x, i.z, i.rot, i.status, i.paid_buy, i.paid_build, i.paid_exterior, i.paid_decor,
                   i.gross_refund, i.debt_settled, i.debt_written_off, i.cash_refund, i.aquarium_fish, i.hold_reason, i.processed_at,
                   (SELECT COALESCE(SUM(principal_left + interest_left), 0) FROM loans l WHERE l.collateral_asset_id = i.property_asset_id AND l.status = 'ACTIVE') AS debt_now
            FROM agent_home_demolition_items i JOIN players pl ON pl.id = i.owner_player_id
            WHERE i.run_id=? ORDER BY pl.nickname, i.property_asset_id
            """).param(run).query((rs, i) -> {
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("propertyId", rs.getObject(1, UUID.class).toString());
                m.put("ownerId", rs.getObject(2, UUID.class).toString());
                m.put("ownerName", rs.getString(3));
                m.put("x", rs.getDouble(4)); m.put("z", rs.getDouble(5)); m.put("rot", rs.getInt(6));
                m.put("status", rs.getString(7));
                m.put("paidBuy", rs.getObject(8)); m.put("paidBuild", rs.getObject(9)); m.put("paidExterior", rs.getObject(10)); m.put("paidDecor", rs.getObject(11));
                m.put("grossRefund", rs.getObject(12)); m.put("debtSettled", rs.getObject(13)); m.put("debtWrittenOff", rs.getObject(14)); m.put("cashRefund", rs.getObject(15));
                m.put("aquariumFish", rs.getObject(16)); m.put("holdReason", rs.getString(17));
                m.put("processedAt", rs.getObject(18) == null ? null : rs.getObject(18).toString());
                m.put("activeDebtNow", rs.getLong(19));
                return m;
            }).list();
        if (preview) for (Map<String, Object> m : rows) {
            if (!"PENDING".equals(m.get("status"))) continue;
            Paid p = paid(UUID.fromString((String) m.get("ownerId")), UUID.fromString((String) m.get("propertyId")));
            long debt = (long) m.get("activeDebtNow");
            m.put("expectedGrossRefund", p.gross());
            m.put("expectedDebtSettled", Math.min(debt, p.gross()));
            m.put("expectedCashRefund", p.gross() - Math.min(debt, p.gross()));
            m.put("expectedHoldReason", p.buy() <= 0 ? "산 기록(PROPERTY_BUY)이 없음" : p.buy() + p.build() != p.purchasePrice() ? "산 값 + 넓힌 값 ≠ 집값"
                    : p.refunded() > 0 ? "이미 환급 기록이 있음" : null);
        }
        Map<String, Long> counts = new LinkedHashMap<>();
        for (String s : List.of("PENDING", "DONE", "HELD", "SKIPPED")) counts.put(s, rows.stream().filter(m -> s.equals(m.get("status"))).count());
        long refund = 0, debt = 0, off = 0;
        for (Map<String, Object> m : rows) if ("DONE".equals(m.get("status"))) {
            refund += ((Number) m.get("cashRefund")).longValue(); debt += ((Number) m.get("debtSettled")).longValue(); off += ((Number) m.get("debtWrittenOff")).longValue();
        }
        var run0 = db.sql("SELECT reason, created_at, finished_at FROM agent_home_demolition_runs WHERE id=?").param(run)
                .query((rs, i) -> new Object[] {rs.getString(1), rs.getObject(2), rs.getObject(3)}).single();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("runId", run.toString());
        out.put("reason", run0[0]);
        out.put("createdAt", String.valueOf(run0[1]));
        out.put("finishedAt", run0[2] == null ? null : run0[2].toString());
        out.put("targets", rows.size());
        out.put("counts", counts);
        out.put("totalCashRefund", refund);
        out.put("totalDebtSettled", debt);
        out.put("totalDebtWrittenOff", off);
        out.put("items", rows);
        return out;
    }
}
