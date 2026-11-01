package com.ssafy.seoulisland.admin.campaign;

import com.ssafy.seoulisland.admin.AdminReason;
import com.ssafy.seoulisland.admin.AdminAuditLog;
import com.ssafy.seoulisland.admin.AdminBudget;
import com.ssafy.seoulisland.admin.AdminProperties;
import com.ssafy.seoulisland.economy.CoinReasonType;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.mail.MailService;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.StringJoiner;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Consumer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.json.JsonMapper;

/**
 * 보상 캠페인 (docs/designs/admin-console.md §3, server-scale-and-admin.md F-5): 점검 보상 · 이벤트 보상을 여러 명에게 한 번에.
 *
 * <ul>
 *   <li>대상은 {@code ALL_MEMBERS} · {@code ACTIVE_SINCE}(최근 N일 접속)만. 일반 회원(USER · ACTIVE)만, 운영 계정은 뺀다</li>
 *   <li>1인당 금액은 단건 한도({@code app.admin.coin-limit-single}) 이하</li>
 *   <li>"실행" 을 누르는 순간 명단을 {@code campaign_recipients} 에 고정한다. 화면이 미리 본 인원과 다르면 0명 지급하고 409 로 새 숫자를 돌려준다</li>
 *   <li>고정 직후 {@code 인원 × 금액} 이 오늘 남은 서버 발행 예산({@code app.admin.daily-issue-budget})을 넘으면 0명 지급 · DRAFT 그대로</li>
 *   <li>지급은 한 사람씩 따로 트랜잭션 · 멱등 키 {@code campaign:{id}:{playerId}}. 중간에 죽어도 다시 "실행" 하면 PENDING 만 이어서 준다</li>
 *   <li>처음 실행은 미리보기가 준 확인 토큰({@link CampaignConfirmToken})이 있어야 한다. 이어 하기(RUNNING)는 명단이 고정돼 있어 토큰 없이 된다</li>
 *   <li>지급할 사람은 {@code FOR UPDATE SKIP LOCKED} 로 한 명씩 잡는다. 두 관리자가 동시에 이어 하면 서로 다른 사람을 준다</li>
 *   <li>지급 순간 다시 확인해 그 사이 정지(GAME_BAN) · 계정 비활성이면 SKIPPED</li>
 *   <li>받은 사람에게 폰 메일 · 감사 로그는 실행 한 줄(인원 · 총액) + 끝 한 줄</li>
 * </ul>
 */
@Service
public class CampaignService {

    private static final Logger log = LoggerFactory.getLogger(CampaignService.class);
    static final Set<String> TARGETS = Set.of("ALL_MEMBERS", "ACTIVE_SINCE");
    static final int MAX_DAYS = 90;

    private final JdbcClient db;
    private final BusinessOperations operations;
    private final AdminAuditLog audit;
    private final AdminBudget budget;
    private final AdminProperties limits;
    private final MailService mail;
    private final JsonMapper json;
    private final TransactionTemplate tx;
    private final CampaignConfirmToken tokens;
    /** 테스트용: 한 사람 지급 직전에 불린다 (예외를 던지면 그 사람은 이번 실행에서 실패 · PENDING 그대로) */
    volatile Consumer<UUID> beforePay = player -> { };

    public CampaignService(JdbcClient db, BusinessOperations operations, AdminAuditLog audit, AdminBudget budget,
                           AdminProperties limits, MailService mail, JsonMapper json, PlatformTransactionManager txManager,
                           CampaignConfirmToken tokens) {
        this.tokens = tokens;
        this.db = db;
        this.operations = operations;
        this.audit = audit;
        this.budget = budget;
        this.limits = limits;
        this.mail = mail;
        this.json = json;
        this.tx = new TransactionTemplate(txManager);
    }

    /** days: ACTIVE_SINCE 일 때 최근 며칠 (1~90) */
    public record Create(String title, String mailBody, Long amount, String target, Integer days, String reason) {}

    public Map<String, Object> create(UUID admin, Create in, String ip) {
        if (in == null) {
            throw new ApiProblem(400, "INVALID_REQUEST", "제목 · 금액 · 대상 · 사유를 넣어 주세요.");
        }
        String title = in.title() == null ? "" : in.title().strip();
        String body = in.mailBody() == null ? "" : in.mailBody().strip();
        String reason = AdminReason.require(in.reason());
        if (title.isEmpty() || title.length() > 40 || body.length() > 200) {
            throw new ApiProblem(400, "INVALID_REQUEST", "제목 1~40자 · 메일 내용 200자 · 사유 1~500자로 써 주세요.");
        }
        if (in.target() == null || !TARGETS.contains(in.target())) {
            throw new ApiProblem(400, "INVALID_TARGET", "대상은 전체 회원(ALL_MEMBERS) · 최근 접속(ACTIVE_SINCE)만 돼요.");
        }
        Map<String, Object> spec = new LinkedHashMap<>();
        if (in.target().equals("ACTIVE_SINCE")) {
            if (in.days() == null || in.days() < 1 || in.days() > MAX_DAYS) {
                throw new ApiProblem(400, "INVALID_TARGET", "최근 며칠(1~" + MAX_DAYS + ")을 넣어 주세요.");
            }
            spec.put("days", in.days());
        }
        checkAmount(in.amount());
        UUID id = UUID.randomUUID();
        tx.executeWithoutResult(s -> {
            db.sql("""
                    INSERT INTO reward_campaigns (id, title, mail_body, amount, target, target_spec, reason, created_by)
                    VALUES (?, ?, ?, ?, ?, ?::jsonb, ?, ?)
                    """).params(id, title, body, in.amount(), in.target(), json.writeValueAsString(spec), reason, admin).update();
            audit.record(new AdminAuditLog.Entry(admin, "CAMPAIGN_CREATE", "CAMPAIGN", id.toString(), reason,
                    Map.of("title", title, "amount", in.amount(), "target", in.target(), "spec", spec), null, ip));
        });
        return view(id);
    }

    private void checkAmount(Long amount) {
        if (amount == null || amount <= 0) {
            throw new ApiProblem(400, "INVALID_AMOUNT", "1냥 이상을 넣어 주세요.");
        }
        if (amount > limits.coinLimitSingle()) {
            throw new ApiProblem(409, "ADMIN_SINGLE_LIMIT", "한 사람에게 " + limits.coinLimitSingle()
                    + "냥까지만 줄 수 있어요 (단건 한도와 같음).", Map.of("limit", limits.coinLimitSingle()));
        }
    }

    public List<Map<String, Object>> list() {
        return db.sql("SELECT id FROM reward_campaigns ORDER BY created_at DESC LIMIT 50").query(UUID.class).list()
                .stream().map(this::view).toList();
    }

    public Map<String, Object> view(UUID id) {
        return db.sql("""
                SELECT c.*, c.target_spec::text AS spec, p.nickname AS created_by_nickname, r.nickname AS run_by_nickname,
                       (SELECT count(*) FROM campaign_recipients x WHERE x.campaign_id = c.id AND x.status = 'PENDING') AS pending
                  FROM reward_campaigns c JOIN players p ON p.id = c.created_by LEFT JOIN players r ON r.id = c.run_by
                 WHERE c.id = ?
                """).param(id).query((rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", rs.getObject("id", UUID.class));
                    m.put("title", rs.getString("title"));
                    m.put("mailBody", rs.getString("mail_body"));
                    m.put("amount", rs.getLong("amount"));
                    m.put("target", rs.getString("target"));
                    m.put("targetSpec", json.readTree(rs.getString("spec")));
                    m.put("reason", rs.getString("reason"));
                    m.put("status", rs.getString("status"));
                    m.put("createdBy", rs.getString("created_by_nickname"));
                    m.put("runBy", rs.getString("run_by_nickname"));
                    m.put("recipients", rs.getInt("recipients"));
                    m.put("paid", rs.getInt("paid"));
                    m.put("skipped", rs.getInt("skipped"));
                    m.put("pending", rs.getInt("pending"));
                    m.put("paidTotal", rs.getLong("paid_total"));
                    m.put("createdAt", rs.getTimestamp("created_at").toInstant().toString());
                    Timestamp frozen = rs.getTimestamp("frozen_at");
                    m.put("frozenAt", frozen == null ? null : frozen.toInstant().toString());
                    Timestamp done = rs.getTimestamp("finished_at");
                    m.put("finishedAt", done == null ? null : done.toInstant().toString());
                    return m;
                }).optional().orElseThrow(() -> new ApiProblem(404, "NOT_FOUND", "캠페인을 찾을 수 없어요."));
    }

    /** 지금 대상이 되는 사람 (명단 고정 전 미리보기와 고정에 같이 쓴다) */
    private static final String ELIGIBLE = """
            SELECT p.id FROM players p JOIN accounts a ON a.id = p.account_id
             WHERE a.status = 'ACTIVE' AND a.role = 'USER'
               AND NOT EXISTS (SELECT 1 FROM sanctions s WHERE s.player_id = p.id AND s.type = 'GAME_BAN'
                                  AND s.revoked_at IS NULL AND s.starts_at <= now() AND (s.ends_at IS NULL OR s.ends_at > now()))
               AND (CAST(? AS timestamptz) IS NULL OR EXISTS (
                    SELECT 1 FROM play_sessions ps WHERE ps.player_id = p.id AND COALESCE(ps.ended_at, ps.last_seen_at) >= ?))
            """;

    private Timestamp since(Map<String, Object> c) {
        if (!"ACTIVE_SINCE".equals(c.get("target"))) {
            return null;
        }
        int days = ((tools.jackson.databind.JsonNode) c.get("targetSpec")).path("days").asInt(7);
        return Timestamp.from(Instant.now().minus(Duration.ofDays(days)));
    }

    /** 미리보기 "N명 · 총 X냥" (명단은 아직 고정하지 않음) + 오늘 남은 예산 + (DRAFT 면) 이 관리자용 확인 토큰 10분 */
    public Map<String, Object> preview(UUID admin, UUID id) {
        Map<String, Object> c = view(id);
        Map<String, Object> out = new LinkedHashMap<>();
        if ("DRAFT".equals(c.get("status"))) {
            Timestamp since = since(c);
            long n = db.sql("SELECT count(*) FROM (" + ELIGIBLE + ") e").params(since, since).query(Long.class).single();
            long amount = (long) c.get("amount");
            out.put("count", n);
            out.put("total", n * amount);
            CampaignConfirmToken.Issued t = tokens.issue(id, amount, n, admin);
            out.put("confirmToken", t.token());
            out.put("expiresAt", t.expiresAt().toString());
        } else {
            out.put("count", c.get("recipients"));
            out.put("total", (int) c.get("recipients") * (long) c.get("amount"));
        }
        long used = budget.usedToday();
        out.put("budget", budget.budget());
        out.put("usedToday", used);
        out.put("budgetLeft", Math.max(0, budget.budget() - used));
        out.put("campaign", c);
        return out;
    }

    /**
     * expectedCount: 화면이 미리 본 인원 (다르면 0명 지급하고 409). confirmToken: 미리보기가 준 토큰.
     * 처음 실행(DRAFT)은 둘 다 필요하고, 이어 하기(RUNNING)는 둘 다 안 본다. 실행자는 본문이 아니라 세션에서만.
     */
    public record Run(Long expectedCount, String confirmToken) {}

    /** 실행 (처음이면 토큰 확인 → 명단 고정 → 예산 확인 → 한 사람씩 지급) 또는 RUNNING 이면 남은 사람 이어서 */
    public Map<String, Object> run(UUID admin, UUID id, Run in, String ip) {
        Run body = in == null ? new Run(null, null) : in;
        boolean fresh = Boolean.TRUE.equals(tx.execute(s -> freeze(admin, id, body, ip)));
        Map<String, Object> c = view(id);
        long amount = (long) c.get("amount");
        String title = (String) c.get("title");
        String mailBody = (String) c.get("mailBody");
        // 실패한 사람은 이번 실행에서 다시 잡지 않는다 (PENDING 으로 남아 다음 이어 하기 때 다시)
        List<UUID> failedPlayers = new ArrayList<>();
        while (true) {
            AtomicReference<UUID> picked = new AtomicReference<>();
            try {
                tx.executeWithoutResult(s -> {
                    UUID player = nextPending(id, failedPlayers);
                    if (player == null) {
                        return;
                    }
                    picked.set(player);
                    beforePay.accept(player);
                    payOne(id, player, amount, title, mailBody);
                });
            } catch (RuntimeException e) {
                UUID player = picked.get();
                if (player == null) {
                    throw e;
                }
                failedPlayers.add(player);
                log.warn("event=campaign_pay_failed campaign={} player={} error={}", id, player, e.getClass().getSimpleName());
                continue;
            }
            if (picked.get() == null) {
                break;
            }
        }
        tx.executeWithoutResult(s -> finish(admin, id, ip));
        Map<String, Object> out = new LinkedHashMap<>(view(id));
        out.put("resumed", !fresh);
        out.put("failed", failedPlayers.size());
        Map<String, Object> progress = new LinkedHashMap<>();
        progress.put("paid", out.get("paid"));
        progress.put("skipped", out.get("skipped"));
        progress.put("pending", out.get("pending"));
        progress.put("failed", failedPlayers.size());
        out.put("progress", progress);
        return out;
    }

    /** 아직 아무도 잡지 않은 PENDING 한 명을 잠근다 (다른 관리자가 잡은 줄은 건너뜀). 없으면 null */
    private UUID nextPending(UUID id, List<UUID> exclude) {
        StringJoiner skip = new StringJoiner(",", "{", "}");
        exclude.forEach(p -> skip.add(p.toString()));
        return db.sql("""
                SELECT player_id FROM campaign_recipients
                 WHERE campaign_id = ? AND status = 'PENDING' AND NOT (player_id = ANY (CAST(? AS uuid[])))
                 ORDER BY player_id
                 LIMIT 1
                 FOR UPDATE SKIP LOCKED
                """).params(id, skip.toString()).query(UUID.class).optional().orElse(null);
    }

    /** 처음 실행이면 토큰 확인 · 명단 고정하고 true. 이미 RUNNING 이면 false (이어하기, 토큰 안 봄) */
    private boolean freeze(UUID admin, UUID id, Run in, String ip) {
        String status = db.sql("SELECT status FROM reward_campaigns WHERE id = ? FOR UPDATE").param(id).query(String.class)
                .optional().orElseThrow(() -> new ApiProblem(404, "NOT_FOUND", "캠페인을 찾을 수 없어요."));
        if (status.equals("RUNNING")) {
            return false;
        }
        if (!status.equals("DRAFT")) {
            throw new ApiProblem(409, "CAMPAIGN_FINISHED", "이미 끝났거나 취소된 캠페인이에요.");
        }
        Map<String, Object> c = view(id);
        long amount = (long) c.get("amount");
        Long expected = in.expectedCount();
        // 토큰은 지금 금액 · 세션 관리자 · 화면이 보낸 인원으로 다시 계산한다. 하나라도 다르면 0명 지급 (명단 고정 전)
        if (expected == null || in.confirmToken() == null || in.confirmToken().isBlank()
                || !tokens.verify(in.confirmToken(), id, amount, expected, admin)) {
            throw ApiV1Exception.of(ErrorCode.CONFIRM_TOKEN_INVALID);
        }
        checkAmount(amount);
        Timestamp since = since(c);
        int n = db.sql("INSERT INTO campaign_recipients (campaign_id, player_id) SELECT ?, e.id FROM (" + ELIGIBLE + ") e")
                .params(id, since, since).update();
        long total = n * amount;
        if (expected != n) {
            // 예외로 트랜잭션이 되돌아가 명단도 사라진다 (DRAFT 그대로)
            throw new ApiProblem(409, "PREVIEW_CHANGED", "미리 본 뒤로 대상이 바뀌었어요: " + n + "명 · 총 " + total + "냥. 다시 확인해 주세요.",
                    Map.of("count", n, "total", total));
        }
        if (n == 0) {
            throw new ApiProblem(409, "NO_RECIPIENTS", "받을 사람이 없어요.");
        }
        budget.lock();
        long used = budget.usedToday();
        if (used + total > budget.budget()) {
            throw new ApiProblem(409, "ISSUE_BUDGET_EXCEEDED", "총 " + total + "냥이 오늘 남은 지급 예산 "
                    + Math.max(0, budget.budget() - used) + "냥을 넘어요. 대상을 줄이거나 금액을 낮추세요.",
                    Map.of("total", total, "budget", budget.budget(), "usedToday", used));
        }
        db.sql("UPDATE reward_campaigns SET status = 'RUNNING', run_by = ?, frozen_at = now(), recipients = ? WHERE id = ?")
                .params(admin, n, id).update();
        audit.record(new AdminAuditLog.Entry(admin, "CAMPAIGN_RUN", "CAMPAIGN", id.toString(), (String) c.get("reason"),
                Map.of("title", c.get("title"), "amount", amount, "recipients", n, "total", total), null, ip));
        return true;
    }

    /** 한 사람 지급 (자기 트랜잭션). 이미 PAID · SKIPPED 면 아무것도 안 함 */
    void payOne(UUID id, UUID player, long amount, String title, String body) {
        String st = db.sql("SELECT status FROM campaign_recipients WHERE campaign_id = ? AND player_id = ? FOR UPDATE")
                .params(id, player).query(String.class).optional().orElse(null);
        if (!"PENDING".equals(st)) {
            return;
        }
        String campaignStatus = db.sql("SELECT status FROM reward_campaigns WHERE id = ?").param(id).query(String.class).single();
        if (!"RUNNING".equals(campaignStatus)) {
            return;
        }
        // 고정 뒤에 정지 · 비활성이 되었으면 건너뛴다
        String skip = db.sql("""
                SELECT CASE WHEN a.status <> 'ACTIVE' THEN 'INACTIVE'
                            WHEN EXISTS (SELECT 1 FROM sanctions s WHERE s.player_id = p.id AND s.type = 'GAME_BAN' AND s.revoked_at IS NULL
                                           AND s.starts_at <= now() AND (s.ends_at IS NULL OR s.ends_at > now())) THEN 'BANNED'
                            ELSE 'OK'
                       END
                  FROM players p JOIN accounts a ON a.id = p.account_id WHERE p.id = ?
                """).param(player).query(String.class).optional().orElse("MISSING");
        if (!skip.equals("OK")) {
            db.sql("UPDATE campaign_recipients SET status = 'SKIPPED', skip_reason = ? WHERE campaign_id = ? AND player_id = ?")
                    .params(skip, id, player).update();
            return;
        }
        db.sql("SELECT id FROM players WHERE id = ? FOR UPDATE").param(player).query(UUID.class).single();
        var result = operations.execute(player, "ADMIN_CAMPAIGN", "campaign:" + id + ":" + player, id + ":" + amount, 200, op -> {
            long before = db.sql("SELECT coin_balance FROM players WHERE id = ?").param(player).query(Long.class).single();
            final long after;
            try {
                after = Math.addExact(before, amount);
            } catch (ArithmeticException e) {
                throw new ApiProblem(409, "COIN_RANGE_EXCEEDED", "지급 후 냥이 signed 64-bit 범위를 벗어납니다.",
                        Map.of("balance", Long.toString(before), "amount", Long.toString(amount)));
            }
            db.sql("UPDATE players SET coin_balance = ?, row_version = row_version + 1, updated_at = now() WHERE id = ?")
                    .params(after, player).update();
            UUID txId = UUID.randomUUID();
            db.sql("""
                    INSERT INTO coin_transactions (id, player_id, amount, balance_after, reason_type, reason_id, business_operation_id, leg_type)
                    VALUES (?, ?, ?, ?, ?, ?, ?, 'PRIMARY')
                    """).params(txId, player, amount, after, CoinReasonType.ADMIN_ADJUSTMENT.name(), id, op).update();
            String text = (body == null || body.isBlank() ? "운영팀이 보상을 보냈어요." : body)
                    + "\n\n🎁 +" + String.format("%,d", amount) + "냥을 넣어 드렸어요.";
            mail.send(player, MailService.Kind.ADMIN_NOTICE, title, text,
                    Map.of("type", "CAMPAIGN", "campaignId", id.toString(), "amount", amount, "balance", after), "campaign:" + id);
            return Map.of("transactionId", txId.toString(), "balanceAfter", after);
        });
        String txId = result.body().path("transactionId").asString(null);
        db.sql("UPDATE campaign_recipients SET status = 'PAID', transaction_id = CAST(? AS uuid), paid_at = now() WHERE campaign_id = ? AND player_id = ?")
                .params(txId, id, player).update();
    }

    /** 숫자를 명단에서 다시 세고, 남은 사람이 없으면 DONE + 감사 한 줄 */
    private void finish(UUID admin, UUID id, String ip) {
        db.sql("SELECT id FROM reward_campaigns WHERE id = ? FOR UPDATE").param(id).query(UUID.class).single();
        db.sql("""
                UPDATE reward_campaigns c SET
                    paid = (SELECT count(*) FROM campaign_recipients r WHERE r.campaign_id = c.id AND r.status = 'PAID'),
                    skipped = (SELECT count(*) FROM campaign_recipients r WHERE r.campaign_id = c.id AND r.status = 'SKIPPED'),
                    paid_total = c.amount * (SELECT count(*) FROM campaign_recipients r WHERE r.campaign_id = c.id AND r.status = 'PAID')
                 WHERE c.id = ?
                """).param(id).update();
        int done = db.sql("""
                UPDATE reward_campaigns c SET status = 'DONE', finished_at = now()
                 WHERE c.id = ? AND c.status = 'RUNNING'
                   AND NOT EXISTS (SELECT 1 FROM campaign_recipients r WHERE r.campaign_id = c.id AND r.status = 'PENDING')
                """).param(id).update();
        if (done == 1) {
            Map<String, Object> c = view(id);
            audit.record(new AdminAuditLog.Entry(admin, "CAMPAIGN_DONE", "CAMPAIGN", id.toString(), (String) c.get("reason"),
                    Map.of("paid", c.get("paid"), "skipped", c.get("skipped"), "paidTotal", c.get("paidTotal")), null, ip));
        }
    }

    public record Cancel(String reason) {}

    /** DRAFT 는 취소, RUNNING 이면 아직 못 받은 사람을 SKIPPED(CANCELLED) 로 두고 멈춘다 (이미 준 냥은 그대로) */
    public Map<String, Object> cancel(UUID admin, UUID id, Cancel in, String ip) {
        AdminReason.require(in == null ? null : in.reason());
        tx.executeWithoutResult(s -> {
            String status = db.sql("SELECT status FROM reward_campaigns WHERE id = ? FOR UPDATE").param(id).query(String.class)
                    .optional().orElseThrow(() -> new ApiProblem(404, "NOT_FOUND", "캠페인을 찾을 수 없어요."));
            if (!status.equals("DRAFT") && !status.equals("RUNNING")) {
                throw new ApiProblem(409, "CAMPAIGN_FINISHED", "이미 끝났거나 취소된 캠페인이에요.");
            }
            int skipped = db.sql("UPDATE campaign_recipients SET status = 'SKIPPED', skip_reason = 'CANCELLED' WHERE campaign_id = ? AND status = 'PENDING'")
                    .param(id).update();
            db.sql("""
                    UPDATE reward_campaigns c SET status = 'CANCELLED', finished_at = now(),
                        skipped = (SELECT count(*) FROM campaign_recipients r WHERE r.campaign_id = c.id AND r.status = 'SKIPPED')
                     WHERE c.id = ?
                    """).param(id).update();
            audit.record(new AdminAuditLog.Entry(admin, "CAMPAIGN_CANCEL", "CAMPAIGN", id.toString(), in.reason().strip(),
                    Map.of("from", status, "unpaid", skipped), null, ip));
        });
        return view(id);
    }
}
