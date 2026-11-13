package com.ssafy.seoulisland.loan;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;
import com.ssafy.seoulisland.property.HomeSiteService;
import com.ssafy.seoulisland.property.PropertyClock;
import com.ssafy.seoulisland.property.PropertyEconomyService;
import com.ssafy.seoulisland.property.PropertyService;

/**
 * 동글서울 은행 대출. 규칙은 {@link LoanRules}.
 *
 * <p>잠금 순서: players 행 → (주택담보) parcel 행 → 새 loan / (현금 대출) 담보 집 → 새 loan / (상환) loans 행.
 * 압류도 같은 방향이다: 후보를 잠금 없이 고른 뒤 players → 담보 집(owned_assets · property_instances)
 * → 그 집의 ACTIVE loans(id 순, SKIP LOCKED) → 만기 재확인. 집 한 채마다 따로 커밋한다.
 * 사용자 판매(players → 집 → loans)와도 같은 방향이라 상환·판매·압류가 서로 교착하지 않는다.
 * 상환 중인 대출 행은 압류가 SKIP LOCKED 로 건너뛰고 다음 확인 때 다시 본다.
 *
 * <p>이자는 따로 돌리는 작업 없이, 조회·상환할 때 지난 날 수만큼 더한다 ({@link LoanRules#accrue}).
 */
@Service
@org.springframework.boot.context.properties.EnableConfigurationProperties(LoanProperties.class)
public class LoanService {
    private final JdbcClient db;
    private final BusinessOperations operations;
    private final PropertyService properties;
    private final PropertyEconomyService economy;
    private final PropertyClock clock;
    private final TransactionTemplate tx;
    private final Duration day;
    /** 대출 조건 (app.loan.*, 기본값 = 예전 상수) */
    private final LoanProperties config;

    private final com.ssafy.seoulisland.mail.MailService mail;
    private final HomeSiteService homeSites;

    public LoanService(JdbcClient db, BusinessOperations operations, PropertyService properties, PropertyEconomyService economy,
            PropertyClock clock, PlatformTransactionManager txManager, com.ssafy.seoulisland.mail.MailService mail, HomeSiteService homeSites,
            LoanProperties config) {
        this.config = config;
        this.db = db;
        this.operations = operations;
        this.properties = properties;
        this.economy = economy;
        this.mail = mail;
        this.homeSites = homeSites;
        this.clock = clock;
        this.tx = new TransactionTemplate(txManager);
        this.day = Duration.ofMinutes(config.dayMinutes());
    }

    // --- 조회 ----------------------------------------------------------------

    /** 내 대출(최근 20건) · 담보로 쓸 수 있는 내 집과 한도 · 규칙. */
    @Transactional
    public Map<String, Object> status(UUID account) {
        UUID p = player(account, false);
        for (UUID id : db.sql("SELECT id FROM loans WHERE player_id=? AND status='ACTIVE'").param(p).query(UUID.class).list()) accrue(id);
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("rules", rules());
        body.put("serverTime", now().toString());
        body.put("overdue", hasOverdue(p));
        body.put("loans", db.sql(VIEW + " WHERE l.player_id=? ORDER BY (l.status='ACTIVE') DESC, l.created_at DESC LIMIT 20")
                .param(p).query((rs, i) -> view(rs)).list());
        body.put("collateral", db.sql("""
                SELECT oa.id, pp.name, pi.purchase_price,
                       COALESCE((SELECT SUM(principal_left) FROM loans WHERE collateral_asset_id=oa.id AND status='ACTIVE'), 0) AS outstanding
                FROM owned_assets oa
                JOIN property_instances pi ON pi.owned_asset_id = oa.id AND pi.released_at IS NULL
                JOIN property_parcels pp ON pp.id = pi.parcel_id
                WHERE oa.owner_player_id=? AND oa.asset_type='PROPERTY' AND oa.lifecycle_status='ACTIVE'
                ORDER BY pi.created_at, oa.id
                """).param(p).query((rs, i) -> {
                    long price = rs.getLong("purchase_price"), outstanding = rs.getLong("outstanding");
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("propertyId", rs.getObject("id"));
                    m.put("name", rs.getString("name"));
                    m.put("price", price);
                    m.put("outstanding", outstanding);
                    m.put("cashLimit", LoanRules.cashLimit(price, outstanding, config.ltvPct(), config.maxCash()));
                    return m;
                }).list());
        return body;
    }

    private Map<String, Object> rules() {
        Map<String, Object> r = new LinkedHashMap<>();
        r.put("dailyRatePct", config.dailyRateBps() / 100.0);
        r.put("termDays", config.termDays());
        r.put("graceDays", config.graceDays());
        r.put("ltvPct", config.ltvPct());
        r.put("minCash", config.minCash());
        r.put("maxCash", config.maxCash());
        r.put("maxActive", config.maxActive());
        r.put("dayMinutes", day.toMinutes());
        return r;
    }

    private static final String VIEW = """
            SELECT l.id, l.kind, l.collateral_asset_id, pp.name AS property_name, l.principal, l.principal_left, l.interest_left,
                   l.interest_paid, l.daily_rate_bps, l.created_at, l.due_at, l.foreclose_at, l.closed_at, l.status,
                   (l.status='ACTIVE' AND l.due_at < now()) AS overdue
            FROM loans l
            JOIN property_instances pi ON pi.owned_asset_id = l.collateral_asset_id
            JOIN property_parcels pp ON pp.id = pi.parcel_id
            """;

    private static Map<String, Object> view(ResultSet rs) throws SQLException {
        Map<String, Object> m = new LinkedHashMap<>();
        long principalLeft = rs.getLong("principal_left"), interestLeft = rs.getLong("interest_left");
        m.put("loanId", rs.getObject("id"));
        m.put("kind", rs.getString("kind"));
        m.put("propertyId", rs.getObject("collateral_asset_id"));
        m.put("propertyName", rs.getString("property_name"));
        m.put("principal", rs.getLong("principal"));
        m.put("principalLeft", principalLeft);
        m.put("interestLeft", interestLeft);
        m.put("owed", principalLeft + interestLeft);
        m.put("interestPaid", rs.getLong("interest_paid"));
        m.put("dailyRatePct", rs.getInt("daily_rate_bps") / 100.0);
        m.put("status", rs.getBoolean("overdue") ? "OVERDUE" : rs.getString("status"));
        m.put("createdAt", time(rs, "created_at"));
        m.put("dueAt", time(rs, "due_at"));
        m.put("forecloseAt", time(rs, "foreclose_at"));
        m.put("closedAt", time(rs, "closed_at"));
        return m;
    }

    private Map<String, Object> loanView(UUID loan) {
        return db.sql(VIEW + " WHERE l.id=?").param(loan).query((rs, i) -> view(rs)).single();
    }

    // --- 빌리기 --------------------------------------------------------------

    /**
     * 주택담보대출로 집 사기. 대출금이 지갑에 들어왔다가 같은 작업에서 바로 집값으로 나간다.
     * 집값에서 대출금을 뺀 나머지(최소 30%)는 내 냥으로 낸다.
     */
    @Transactional
    public BusinessOperations.Result mortgage(UUID account, UUID parcelId, long loanAmount, String key) {
        if (loanAmount < 1) throw new ApiProblem(400, "INVALID_AMOUNT", "빌릴 금액은 1냥 이상이어야 합니다.");
        UUID p = player(account, true);
        return operations.execute(p, "LOAN_MORTGAGE", key, "mortgage:" + parcelId + ":" + loanAmount, 201, op -> {
            checkCanBorrow(p);
            long price = db.sql("SELECT base_price FROM property_parcels WHERE id=?").param(parcelId).query(Long.class).optional()
                    .orElseThrow(() -> new ApiProblem(404, "PARCEL_NOT_FOUND", "없는 집입니다."));
            long limit = LoanRules.headroom(price, 0, config.ltvPct());
            if (loanAmount > limit)
                throw new ApiProblem(422, "LOAN_LIMIT", "집값의 " + config.ltvPct() + "% 까지만 빌릴 수 있어요.", Map.of("limit", limit));
            long balance = db.sql("SELECT coin_balance FROM players WHERE id=?").param(p).query(Long.class).single();
            if (balance + loanAmount < price)
                throw new ApiProblem(422, "INSUFFICIENT_COIN", "대출을 받아도 집값이 모자랍니다.",
                        Map.of("price", price, "coinBalance", balance, "loanAmount", loanAmount));
            UUID loan = UUID.randomUUID();
            disburse(p, loan, loanAmount, op, "LOAN_CREDIT");
            Map<String, Object> body = properties.buyParcel(p, parcelId, op);
            insertLoan(loan, p, "MORTGAGE", (UUID) body.get("propertyId"), loanAmount, op);
            body.put("loan", loanView(loan));
            return body;
        });
    }

    /**
     * 주택담보대출로 배치형 단독주택 사기 (필지가 사는 순간 생기므로 parcelId 대신 고른 색). 규칙은 {@link #mortgage} 와 같다:
     * 집값의 {@link LoanProperties#ltvPct()}% 까지 빌리고 나머지는 내 냥. 담보는 새로 산 그 집 — 못 갚아 압류되면 섬에서 집이 내려간다.
     */
    @Transactional
    public BusinessOperations.Result mortgageHome(UUID account, String roof, String wall, long loanAmount, String key) {
        if (loanAmount < 1) throw new ApiProblem(400, "INVALID_AMOUNT", "빌릴 금액은 1냥 이상이어야 합니다.");
        UUID p = player(account, true);
        return operations.execute(p, "LOAN_MORTGAGE_HOME", key, "mortgage-home:" + roof + ":" + wall + ":" + loanAmount, 201, op -> {
            homeSites.requireRoom(p, roof, wall);
            checkCanBorrow(p);
            long price = homeSites.price(), limit = LoanRules.headroom(price, 0, config.ltvPct());
            if (loanAmount > limit)
                throw new ApiProblem(422, "LOAN_LIMIT", "집값의 " + config.ltvPct() + "% 까지만 빌릴 수 있어요.", Map.of("limit", limit));
            long balance = db.sql("SELECT coin_balance FROM players WHERE id=?").param(p).query(Long.class).single();
            if (balance + loanAmount < price)
                throw new ApiProblem(422, "INSUFFICIENT_COIN", "대출을 받아도 집값이 모자랍니다.",
                        Map.of("price", price, "coinBalance", balance, "loanAmount", loanAmount));
            UUID loan = UUID.randomUUID();
            disburse(p, loan, loanAmount, op, "LOAN_CREDIT");
            Map<String, Object> body = homeSites.buyInside(p, roof, wall, op);
            insertLoan(loan, p, "MORTGAGE", (UUID) body.get("propertyId"), loanAmount, op);
            body.put("loan", loanView(loan));
            return body;
        });
    }

    /** 가진 집을 담보로 현금 대출. 지갑에 들어온다. */
    @Transactional
    public BusinessOperations.Result cash(UUID account, UUID propertyId, long amount, String key) {
        if (amount < config.minCash() || amount > config.maxCash())
            throw new ApiProblem(400, "INVALID_AMOUNT", "현금 대출은 " + config.minCash() + "~" + config.maxCash() + "냥이에요.");
        UUID p = player(account, true);
        return operations.execute(p, "LOAN_CASH", key, "cash:" + propertyId + ":" + amount, 201, op -> {
            checkCanBorrow(p);
            long price = db.sql("""
                    SELECT pi.purchase_price FROM owned_assets oa
                    JOIN property_instances pi ON pi.owned_asset_id = oa.id AND pi.released_at IS NULL
                    WHERE oa.id=? AND oa.owner_player_id=? AND oa.asset_type='PROPERTY' AND oa.lifecycle_status='ACTIVE'
                    FOR UPDATE OF oa
                    """).params(propertyId, p).query(Long.class).optional()
                    .orElseThrow(() -> new ApiProblem(404, "PROPERTY_NOT_FOUND", "담보로 쓸 내 집을 찾을 수 없습니다."));
            long outstanding = db.sql("SELECT COALESCE(SUM(principal_left),0) FROM loans WHERE collateral_asset_id=? AND status='ACTIVE'")
                    .param(propertyId).query(Long.class).single();
            long limit = LoanRules.cashLimit(price, outstanding, config.ltvPct(), config.maxCash());
            if (amount > limit)
                throw new ApiProblem(422, "LOAN_LIMIT", "이 집으로는 " + limit + "냥까지 빌릴 수 있어요.", Map.of("limit", limit));
            UUID loan = UUID.randomUUID();
            long after = disburse(p, loan, amount, op, "PRIMARY");
            insertLoan(loan, p, "CASH", propertyId, amount, op);
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("operationId", op);
            body.put("loan", loanView(loan));
            body.put("coinBalance", after);
            return body;
        });
    }

    private void checkCanBorrow(UUID p) {
        if (hasOverdue(p))
            throw new ApiProblem(409, "LOAN_OVERDUE", "연체 중인 대출을 먼저 갚아야 새로 빌릴 수 있어요.");
        long active = db.sql("SELECT count(*) FROM loans WHERE player_id=? AND status='ACTIVE'").param(p).query(Long.class).single();
        if (active >= config.maxActive())
            throw new ApiProblem(409, "TOO_MANY_LOANS", "대출은 동시에 " + config.maxActive() + "건까지예요.", Map.of("maxActive", config.maxActive()));
    }

    private boolean hasOverdue(UUID p) {
        return db.sql("SELECT EXISTS(SELECT 1 FROM loans WHERE player_id=? AND status='ACTIVE' AND due_at < now())").param(p).query(Boolean.class).single();
    }

    private long disburse(UUID p, UUID loan, long amount, UUID op, String leg) {
        long after = db.sql("UPDATE players SET coin_balance=coin_balance+?,row_version=row_version+1,updated_at=now() WHERE id=? RETURNING coin_balance")
                .params(amount, p).query(Long.class).single();
        db.sql("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id,leg_type) VALUES(?,?,?,?,'LOAN_DISBURSE',?,?,?)")
                .params(UUID.randomUUID(), p, amount, after, loan, op, leg).update();
        return after;
    }

    /** 새 대출 행. 이자율 · 기한 · 압류 시각은 지금 설정값으로 행에 저장한다 — 나중에 설정이 바뀌어도 이 대출은 그대로. */
    private void insertLoan(UUID loan, UUID p, String kind, UUID collateral, long amount, UUID op) {
        long minutes = day.toMinutes();
        db.sql("""
                INSERT INTO loans(id, player_id, kind, collateral_asset_id, principal, principal_left, daily_rate_bps,
                                  accrued_until, due_at, foreclose_at, business_operation_id)
                VALUES (?, ?, ?, ?, ?, ?, ?, now(), now() + make_interval(mins => ?), now() + make_interval(mins => ?), ?)
                """).params(loan, p, kind, collateral, amount, amount, config.dailyRateBps(),
                Math.toIntExact(minutes * config.termDays()), Math.toIntExact(minutes * (config.termDays() + config.graceDays())), op).update();
    }

    // --- 갚기 ----------------------------------------------------------------

    /** 갚기. 이자부터, 남는 만큼 원금. 갚을 돈보다 많이 보내면 갚을 돈까지만 빠진다. */
    @Transactional
    public BusinessOperations.Result repay(UUID account, UUID loanId, long amount, String key) {
        if (amount < 1) throw new ApiProblem(400, "INVALID_AMOUNT", "갚을 금액은 1냥 이상이어야 합니다.");
        UUID p = player(account, true);
        return operations.execute(p, "LOAN_REPAY", key, "repay:" + loanId + ":" + amount, 201, op -> {
            String status = db.sql("SELECT status FROM loans WHERE id=? AND player_id=? FOR UPDATE").params(loanId, p).query(String.class).optional()
                    .orElseThrow(() -> new ApiProblem(404, "LOAN_NOT_FOUND", "대출을 찾을 수 없습니다."));
            if (!"ACTIVE".equals(status))
                throw new ApiProblem(409, "LOAN_CLOSED", "PAID".equals(status) ? "이미 다 갚은 대출이에요." : "압류로 끝난 대출이에요.");
            accrue(loanId);
            long[] left = db.sql("SELECT interest_left, principal_left FROM loans WHERE id=?").param(loanId)
                    .query((rs, i) -> new long[] {rs.getLong(1), rs.getLong(2)}).single();
            LoanRules.Payment pay = LoanRules.split(amount, left[0], left[1]);
            long balance = db.sql("SELECT coin_balance FROM players WHERE id=?").param(p).query(Long.class).single();
            if (balance < pay.total())
                throw new ApiProblem(422, "INSUFFICIENT_COIN", "냥이 모자랍니다.", Map.of("amount", pay.total(), "coinBalance", balance));
            long after = db.sql("UPDATE players SET coin_balance=coin_balance-?,row_version=row_version+1,updated_at=now() WHERE id=? RETURNING coin_balance")
                    .params(pay.total(), p).query(Long.class).single();
            db.sql("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id) VALUES(?,?,?,?,'LOAN_REPAY',?,?)")
                    .params(UUID.randomUUID(), p, -pay.total(), after, loanId, op).update();
            db.sql("""
                    UPDATE loans SET interest_left = interest_left - ?, principal_left = principal_left - ?, interest_paid = interest_paid + ?,
                           status = CASE WHEN interest_left - ? = 0 AND principal_left - ? = 0 THEN 'PAID' ELSE status END,
                           closed_at = CASE WHEN interest_left - ? = 0 AND principal_left - ? = 0 THEN now() ELSE closed_at END
                    WHERE id=?
                    """).params(pay.interest(), pay.principal(), pay.interest(), pay.interest(), pay.principal(), pay.interest(), pay.principal(), loanId).update();
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("operationId", op);
            body.put("paid", pay.total());
            body.put("interestPaid", pay.interest());
            body.put("principalPaid", pay.principal());
            body.put("coinBalance", after);
            body.put("loan", loanView(loanId));
            return body;
        });
    }

    /** 정산 전에 이자를 오늘까지 반영 (에이전트 집 철거 정산 · AgentHomeDemolitionService). 호출자 트랜잭션 안에서. */
    public void accrueForSettlement(UUID loanId) { accrue(loanId); }

    /** 이자 반영. 같은 시점에 두 번 더해지지 않게 accrued_until 이 그대로일 때만 바꾼다. */
    private void accrue(UUID loanId) {
        var row = db.sql("SELECT principal_left, daily_rate_bps, accrued_until, foreclose_at FROM loans WHERE id=? AND status='ACTIVE'")
                .param(loanId).query((rs, i) -> new Object[] {rs.getLong(1), rs.getInt(2),
                        rs.getObject(3, OffsetDateTime.class).toInstant(), rs.getObject(4, OffsetDateTime.class).toInstant()}).optional();
        if (row.isEmpty()) return;
        Instant from = (Instant) row.get()[2];
        var a = LoanRules.accrue((long) row.get()[0], (int) row.get()[1], from, now(), (Instant) row.get()[3], day);
        if (a.days() == 0) return;
        db.sql("UPDATE loans SET interest_left = interest_left + ?, accrued_until = ? WHERE id=? AND accrued_until = ? AND status='ACTIVE'")
                .params(a.interest(), a.accruedUntil().atOffset(ZoneOffset.UTC), loanId, from.atOffset(ZoneOffset.UTC)).update();
    }

    // --- 압류 ----------------------------------------------------------------

    public record Foreclosed(UUID player, String propertyName, List<UUID> loans, long settledIncome) {}

    /** 압류 시각이 지난 담보 집을 하나씩 (집마다 따로 커밋). 스케줄러와 테스트가 부른다. 후보는 잠금 없이 고른다. */
    public List<Foreclosed> forecloseDue() {
        var houses = db.sql("SELECT DISTINCT collateral_asset_id, player_id FROM loans WHERE status='ACTIVE' AND foreclose_at <= now()")
                .query((rs, i) -> new UUID[] {rs.getObject(1, UUID.class), rs.getObject(2, UUID.class)}).list();
        var done = new ArrayList<Foreclosed>();
        for (UUID[] house : houses) {
            Foreclosed f = tx.execute(s -> foreclose(house[1], house[0]));
            if (f != null) done.add(f);
        }
        return done;
    }

    /**
     * 집 한 채 압류. 그 집에 걸린 대출은 아직 기한 전인 것까지 모두 담보를 잃어 FORECLOSED 로 끝난다.
     * 미수령 수익을 먼저 정산한다(양수만 원장). 차는 부동산과 상관없이 그대로 내 차다 (차고 · 주차 제도 폐지).
     */
    private Foreclosed foreclose(UUID player, UUID house) {
        db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(player).query(UUID.class).single();
        var row = economy.lock(house);
        if (row == null || row.released() || !player.equals(row.owner())) return null;
        long active = db.sql("SELECT count(*) FROM loans WHERE collateral_asset_id=? AND status='ACTIVE'").param(house).query(Long.class).single();
        var locked = db.sql("""
                SELECT id, foreclose_at <= now() AS due FROM loans
                WHERE collateral_asset_id=? AND status='ACTIVE' ORDER BY id FOR UPDATE SKIP LOCKED
                """).param(house).query((rs, i) -> new Object[] {rs.getObject(1, UUID.class), rs.getBoolean(2)}).list();
        // 상환 중인 대출이 있으면 이번에는 건너뛰고 다음 확인 때 다시 본다
        if (locked.isEmpty() || locked.size() != active) return null;
        // 잠근 뒤 만기를 다시 확인한다. 아직 압류 시각 전이면 아무것도 바꾸지 않는다.
        if (locked.stream().noneMatch(r -> (boolean) r[1])) return null;
        long income = economy.settle(player, row, clock.now(), null).amount();
        String name = properties.terminate(house);
        List<UUID> ids = locked.stream().map(r -> (UUID) r[0]).toList();
        db.sql("UPDATE loans SET status='FORECLOSED', closed_at=now() WHERE collateral_asset_id=? AND status='ACTIVE'").param(house).update();
        // 📱 압류된 회원 메일함 (같은 압류 트랜잭션 · 집마다 한 번)
        String more = income > 0 ? " 그동안 쌓인 수익 " + income + "냥은 받았어요." : "";
        mail.send(player, com.ssafy.seoulisland.mail.MailService.Kind.LOAN_FORECLOSED, "집이 압류됐어요",
                "대출을 기한 안에 다 갚지 못해서 '" + name + "'이(가) 압류됐어요." + more,
                Map.of("propertyName", name, "loans", ids.size(), "settledIncome", income), "foreclose:" + house);
        return new Foreclosed(player, name, ids, income);
    }

    // --- 상환 안내 메일 --------------------------------------------------------

    public record Reminder(UUID player, UUID loan, String stage, long owed) {}

    private static final java.time.ZoneId KST = java.time.ZoneId.of("Asia/Seoul");
    private static final java.time.format.DateTimeFormatter WHEN = java.time.format.DateTimeFormatter.ofPattern("M월 d일 HH:mm");

    /**
     * 갚는 중인 대출마다 상환 안내 메일. 단계는 지금 시각으로 정하고 가장 늦은 단계 하나만 보낸다
     * (서버가 꺼져 있다 켜져도 지난 안내를 몰아 보내지 않는다):
     * D7 = 빌린 지 {@link LoanRules#REMIND_AFTER_DAYS}일, D12 = 기한 {@link LoanRules#REMIND_BEFORE_DUE_DAYS}일 전,
     * OVERDUE = 기한이 지났고 압류 시각 전. 같은 대출 · 같은 단계는 dedupe_key 'loan:&lt;id&gt;:reminder:&lt;단계&gt;' 로 한 번만
     * (여러 서버 · 재시작에도). 후보는 잠금 없이 고르고, 대출마다 players → loan(SKIP LOCKED) 순으로 잠가 따로 커밋한다
     * (상환과 같은 잠금 방향). 스케줄러와 테스트가 부른다.
     */
    public List<Reminder> remindDue() {
        int minutes = (int) day.toMinutes();
        var candidates = db.sql("""
                SELECT id, player_id, stage FROM (
                    SELECT l.id, l.player_id,
                           CASE WHEN l.due_at <= now() THEN 'OVERDUE'
                                WHEN l.due_at - make_interval(mins => :before) <= now() THEN 'D12'
                                WHEN l.created_at + make_interval(mins => :after) <= now() THEN 'D7' END AS stage
                    FROM loans l
                    WHERE l.status='ACTIVE' AND l.foreclose_at > now()
                ) c
                WHERE stage IS NOT NULL
                  AND NOT EXISTS (SELECT 1 FROM player_mail m WHERE m.player_id=c.player_id AND m.dedupe_key = 'loan:' || c.id || ':reminder:' || c.stage)
                """).param("before", minutes * LoanRules.REMIND_BEFORE_DUE_DAYS).param("after", minutes * LoanRules.REMIND_AFTER_DAYS)
                .query((rs, i) -> new Object[] {rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3)}).list();
        var sent = new ArrayList<Reminder>();
        for (Object[] c : candidates) {
            Reminder r = tx.execute(s -> remind((UUID) c[1], (UUID) c[0], (String) c[2]));
            if (r != null) sent.add(r);
        }
        return sent;
    }

    private Reminder remind(UUID player, UUID loanId, String stage) {
        db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(player).query(UUID.class).single();
        // 상환 중이면 건너뛰고 다음 확인 때 다시 본다. 잠근 뒤 아직 ACTIVE · 압류 전인지 다시 확인한다.
        if (db.sql("SELECT id FROM loans WHERE id=? AND status='ACTIVE' AND foreclose_at > now() FOR UPDATE SKIP LOCKED")
                .param(loanId).query(UUID.class).optional().isEmpty()) return null;
        accrue(loanId);
        record Row(String name, long owed, Instant due, Instant foreclose, int rateBps) {}
        Row row = db.sql("""
                SELECT pp.name, l.principal_left + l.interest_left AS owed, l.due_at, l.foreclose_at, l.daily_rate_bps FROM loans l
                JOIN property_instances pi ON pi.owned_asset_id = l.collateral_asset_id
                JOIN property_parcels pp ON pp.id = pi.parcel_id
                WHERE l.id=?
                """).param(loanId).query((rs, i) -> new Row(rs.getString(1), rs.getLong(2),
                        rs.getObject(3, OffsetDateTime.class).toInstant(), rs.getObject(4, OffsetDateTime.class).toInstant(), rs.getInt(5))).single();
        String due = WHEN.format(row.due().atZone(KST)), foreclose = WHEN.format(row.foreclose().atZone(KST));
        String rate = java.math.BigDecimal.valueOf(row.rateBps(), 2).stripTrailingZeros().toPlainString();
        String title, body;
        switch (stage) {
            case "D7" -> {
                title = "대출 상환 안내 (빌린 지 " + LoanRules.REMIND_AFTER_DAYS + "일)";
                body = "'" + row.name() + "'을(를) 담보로 빌린 대출, 지금 갚을 돈은 " + row.owed() + "냥이에요. 기한은 " + due + "까지예요. "
                        + "남은 원금에 하루 " + rate + "% 이자가 붙으니 일찍 갚을수록 좋아요. 은행 창구에서 언제든 일부·전부 갚을 수 있어요.";
            }
            case "D12" -> {
                title = "대출 기한이 " + LoanRules.REMIND_BEFORE_DUE_DAYS + "일 남았어요";
                body = "'" + row.name() + "' 담보 대출 기한(" + due + ")이 다가와요. 지금 갚을 돈은 " + row.owed() + "냥이에요. "
                        + "기한이 지나면 연체가 되어 새로 빌릴 수 없어요. 은행 창구에서 갚아 주세요.";
            }
            default -> {
                title = "대출 기한이 지났어요 (연체)";
                body = "'" + row.name() + "' 담보 대출 기한(" + due + ")이 지났어요. 지금 갚을 돈은 " + row.owed() + "냥이에요. "
                        + foreclose + "까지 다 갚지 못하면 담보 집이 압류되고, 그동안 갚은 돈은 돌려받지 못해요. 은행 창구에서 서둘러 갚아 주세요.";
            }
        }
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("loanId", loanId);
        data.put("stage", stage);
        data.put("propertyName", row.name());
        data.put("owed", row.owed());
        data.put("dueAt", row.due().toString());
        data.put("forecloseAt", row.foreclose().toString());
        boolean ok = mail.send(player, com.ssafy.seoulisland.mail.MailService.Kind.LOAN_REMINDER, title, body, data,
                "loan:" + loanId + ":reminder:" + stage);
        return ok ? new Reminder(player, loanId, stage, row.owed()) : null;
    }

    // --- 도우미 --------------------------------------------------------------

    /** 트랜잭션 시작 시각 (DB 기준). 대출 기한도 DB now() 로 저장해서 시계가 한 군데다. */
    private Instant now() {
        return db.sql("SELECT now()").query(OffsetDateTime.class).single().toInstant();
    }

    private UUID player(UUID account, boolean lock) {
        return db.sql("SELECT id FROM players WHERE account_id=?" + (lock ? " FOR UPDATE" : "")).param(account).query(UUID.class).optional()
                .orElseThrow(() -> new ApiProblem(401, "AUTH_REQUIRED", "플레이어를 찾을 수 없습니다."));
    }

    private static String time(ResultSet rs, String column) throws SQLException {
        var t = rs.getObject(column, OffsetDateTime.class);
        return t == null ? null : t.toString();
    }
}
