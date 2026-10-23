package com.ssafy.seoulisland.admin;

import com.ssafy.seoulisland.economy.CoinReasonType;
import com.ssafy.seoulisland.mail.MailService;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;
import com.ssafy.seoulisland.mvp.BusinessOperations.Result;
import com.ssafy.seoulisland.mvp.QuestService;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

/**
 * 관리자 유저 조회 · 코인 지급과 회수 (docs/designs/admin-console.md §3, §5).
 *
 * <p>코인은 원장({@code coin_transactions}, 사유 {@code ADMIN_ADJUSTMENT})으로만 움직인다. 잔액을 직접 고치지 않는다.
 * 같은 Idempotency-Key 로 두 번 눌러도 한 번만 반영된다.
 */
@Service
public class AdminPlayerService {

    private static final int SEARCH_LIMIT = 20;

    private final JdbcClient db;
    private final BusinessOperations operations;
    private final AdminAuditLog audit;
    private final MailService mail;
    private final AdminProperties limits;
    private final JsonMapper json;

    public AdminPlayerService(JdbcClient db, BusinessOperations operations, AdminAuditLog audit, MailService mail,
                              AdminProperties limits, JsonMapper json) {
        this.db = db;
        this.operations = operations;
        this.audit = audit;
        this.mail = mail;
        this.limits = limits;
        this.json = json;
    }

    /** 닉네임 일부 · 로그인 id · 플레이어 id 로 찾는다. */
    @Transactional(readOnly = true)
    public List<Map<String, Object>> search(String q) {
        String query = q == null ? "" : q.strip();
        if (query.isEmpty()) {
            return List.of();
        }
        UUID id = uuidOrNull(query);
        String like = "%" + query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
        return db.sql("""
                SELECT p.id, p.nickname, p.coin_balance, p.created_at, a.status, a.role,
                       EXISTS(SELECT 1 FROM play_sessions s WHERE s.player_id = p.id AND s.ended_at IS NULL) AS online
                  FROM players p JOIN accounts a ON a.id = p.account_id
                 WHERE p.id = ? OR p.nickname ILIKE ?
                    OR p.account_id IN (SELECT account_id FROM auth_identities WHERE provider_subject = ?)
                 ORDER BY (p.id = ?) DESC, p.created_at DESC
                 LIMIT ?
                """).params(id, like, query, id, SEARCH_LIMIT).query((rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", rs.getObject("id", UUID.class));
                    m.put("nickname", rs.getString("nickname"));
                    m.put("coinBalance", rs.getLong("coin_balance"));
                    m.put("createdAt", rs.getTimestamp("created_at").toInstant().toString());
                    m.put("status", rs.getString("status"));
                    m.put("role", rs.getString("role"));
                    m.put("online", rs.getBoolean("online"));
                    return m;
                }).list();
    }

    /** 유저 상세: 기본 정보 · 잔액 · 최근 원장 · 최근 접속. 로그인 id 는 가려서 준다. */
    @Transactional(readOnly = true)
    public Map<String, Object> detail(UUID playerId) {
        Map<String, Object> p = db.sql("""
                SELECT p.id, p.nickname, p.coin_balance, p.created_at, a.id AS account_id, a.status, a.role,
                       (SELECT provider_subject FROM auth_identities ai WHERE ai.account_id = a.id ORDER BY ai.created_at LIMIT 1) AS login_id,
                       EXISTS(SELECT 1 FROM play_sessions s WHERE s.player_id = p.id AND s.ended_at IS NULL) AS online
                  FROM players p JOIN accounts a ON a.id = p.account_id WHERE p.id = ?
                """).param(playerId).query((rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", rs.getObject("id", UUID.class));
                    m.put("nickname", rs.getString("nickname"));
                    m.put("coinBalance", rs.getLong("coin_balance"));
                    m.put("createdAt", rs.getTimestamp("created_at").toInstant().toString());
                    m.put("status", rs.getString("status"));
                    m.put("role", rs.getString("role"));
                    m.put("loginId", mask(rs.getString("login_id")));
                    m.put("online", rs.getBoolean("online"));
                    return m;
                }).optional().orElseThrow(() -> new ApiProblem(404, "NOT_FOUND", "플레이어를 찾을 수 없어요."));
        p.put("ledger", db.sql("""
                SELECT id, amount, balance_after, reason_type, created_at FROM coin_transactions
                 WHERE player_id = ? ORDER BY created_at DESC, id DESC LIMIT 20
                """).param(playerId).query((rs, i) -> Map.<String, Object>of(
                        "id", rs.getObject("id", UUID.class), "amount", rs.getLong("amount"),
                        "balanceAfter", rs.getLong("balance_after"), "reasonType", rs.getString("reason_type"),
                        "createdAt", rs.getTimestamp("created_at").toInstant().toString())).list());
        p.put("sessions", db.sql("""
                SELECT started_at, ended_at, end_reason,
                       EXTRACT(EPOCH FROM (COALESCE(ended_at, now()) - started_at))::bigint AS seconds
                  FROM play_sessions WHERE player_id = ? ORDER BY started_at DESC LIMIT 10
                """).param(playerId).query((rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("startedAt", rs.getTimestamp("started_at").toInstant().toString());
                    Timestamp ended = rs.getTimestamp("ended_at");
                    m.put("endedAt", ended == null ? null : ended.toInstant().toString());
                    m.put("endReason", rs.getString("end_reason"));
                    m.put("seconds", rs.getLong("seconds"));
                    return m;
                }).list());
        return p;
    }

    /** 가린 로그인 id 펼치기. 보는 것도 감사 로그에 남긴다 (사유를 비우면 "CS 조회"). */
    @Transactional
    public Map<String, Object> revealIdentity(UUID adminPlayerId, UUID playerId, String reason, String ip) {
        List<Map<String, Object>> ids = db.sql("""
                SELECT ai.provider, ai.provider_subject FROM auth_identities ai
                  JOIN players p ON p.account_id = ai.account_id WHERE p.id = ? ORDER BY ai.created_at
                """).param(playerId).query((rs, i) -> Map.<String, Object>of(
                        "provider", rs.getString("provider"), "loginId", rs.getString("provider_subject"))).list();
        if (ids.isEmpty()) {
            throw new ApiProblem(404, "NOT_FOUND", "플레이어를 찾을 수 없어요.");
        }
        audit.record(new AdminAuditLog.Entry(adminPlayerId, "PII_REVEAL", "PLAYER", playerId.toString(),
                reason == null || reason.isBlank() ? "CS 조회" : reason, Map.of(), null, ip));
        return Map.of("identities", ids);
    }

    /** mail: 유저에게 폰 메일로 알릴지 (기본 true) */
    public record Adjust(Long amount, String reason, Boolean mail, String publicReason) {}

    /** 코인 지급(+) · 회수(-). 회수는 잔액까지만. */
    @Transactional
    public Result adjust(UUID adminPlayerId, UUID targetId, Adjust in, String key, String ip) {
        if (in == null || in.amount() == null || in.reason() == null || in.reason().isBlank() || in.reason().length() > 500) {
            throw new ApiProblem(400, "INVALID_REQUEST", "금액과 사유(500자 이내)를 넣어 주세요.");
        }
        long amount = in.amount();
        boolean notify = !Boolean.FALSE.equals(in.mail());
        String publicReason = in.publicReason() == null ? null : in.publicReason().strip();
        if (publicReason != null && publicReason.length() > 100) {
            throw new ApiProblem(400, "INVALID_REQUEST", "유저에게 보여 줄 사유는 100자까지예요.");
        }
        // 요청 해시에 내용 전부: 같은 키로 다른 금액을 보내면 409
        String request = targetId + ":" + amount + ":" + in.reason().strip() + ":" + notify + ":" + publicReason;
        db.sql("SELECT id FROM players WHERE id = ? FOR UPDATE").param(adminPlayerId).query(UUID.class).single();
        return operations.execute(adminPlayerId, "ADMIN_COIN_ADJUST", key, request, 201, op -> {
            // 관리자 여러 명이 동시에 예산을 보지 않게 줄 세운다
            db.sql("SELECT pg_advisory_xact_lock(hashtext('admin-coin-budget'))").query().listOfRows();
            Timestamp dayStart = Timestamp.from(QuestService.periodStart(Instant.now()));
            long adminUsed = db.sql("""
                    SELECT COALESCE(SUM(ABS(ct.amount)), 0) FROM coin_transactions ct
                      JOIN business_operations bo ON bo.id = ct.business_operation_id
                     WHERE bo.actor_player_id = ? AND ct.reason_type = 'ADMIN_ADJUSTMENT' AND ct.created_at >= ?
                    """).params(adminPlayerId, dayStart).query(Long.class).single();
            long issued = db.sql("""
                    SELECT COALESCE(SUM(amount), 0) FROM coin_transactions
                     WHERE reason_type = 'ADMIN_ADJUSTMENT' AND amount > 0 AND created_at >= ?
                    """).param(dayStart).query(Long.class).single();
            CoinLimits.check(limits, amount, adminUsed, issued);

            Long before = db.sql("SELECT coin_balance FROM players WHERE id = ? FOR UPDATE").param(targetId)
                    .query(Long.class).optional()
                    .orElseThrow(() -> new ApiProblem(404, "NOT_FOUND", "플레이어를 찾을 수 없어요."));
            long after = before + amount;
            if (after < 0) {
                throw new ApiProblem(409, "INSUFFICIENT_COIN", "잔액보다 많이 회수할 수 없어요.",
                        Map.of("balance", before));
            }
            db.sql("UPDATE players SET coin_balance = ?, row_version = row_version + 1, updated_at = now() WHERE id = ?")
                    .params(after, targetId).update();
            UUID tx = UUID.randomUUID();
            db.sql("""
                    INSERT INTO coin_transactions (id, player_id, amount, balance_after, reason_type, business_operation_id, leg_type)
                    VALUES (?, ?, ?, ?, ?, ?, 'PRIMARY')
                    """).params(tx, targetId, amount, after, CoinReasonType.ADMIN_ADJUSTMENT.name(), op).update();
            audit.record(new AdminAuditLog.Entry(adminPlayerId, "COIN_ADJUST", "PLAYER", targetId.toString(),
                    in.reason().strip(), Map.of("amount", amount, "balanceBefore", before, "balanceAfter", after,
                            "notify", notify), op, ip));
            if (notify) {
                String title = amount > 0 ? "운영팀이 벨을 보냈어요" : "운영팀이 벨을 회수했어요";
                String body = (amount > 0 ? "+" : "") + String.format("%,d", amount) + "벨"
                        + (publicReason == null || publicReason.isEmpty() ? "" : " · " + publicReason);
                mail.send(targetId, MailService.Kind.ADMIN_NOTICE, title, body,
                        Map.of("type", "COIN", "amount", amount, "balance", after), "admin-coin:" + op);
            }
            Map<String, Object> res = new LinkedHashMap<>();
            res.put("playerId", targetId);
            res.put("amount", amount);
            res.put("balanceBefore", before);
            res.put("balanceAfter", after);
            res.put("transactionId", tx);
            return res;
        });
    }

    /** 감사 로그 (최신순, 대상 · 관리자로 거르기) */
    @Transactional(readOnly = true)
    public List<Map<String, Object>> auditLog(String targetType, String targetId, UUID admin, int limit) {
        return db.sql("""
                SELECT x.id, x.action, x.target_type, x.target_id, x.reason, x.payload::text AS payload, x.created_at,
                       x.admin_player_id, p.nickname AS admin_nickname
                  FROM admin_actions x JOIN players p ON p.id = x.admin_player_id
                 WHERE (CAST(? AS varchar) IS NULL OR x.target_type = ?)
                   AND (CAST(? AS varchar) IS NULL OR x.target_id = ?)
                   AND (CAST(? AS uuid) IS NULL OR x.admin_player_id = ?)
                 ORDER BY x.created_at DESC LIMIT ?
                """).params(targetType, targetType, targetId, targetId, admin, admin, Math.max(1, Math.min(limit, 200)))
                .query((rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", rs.getObject("id", UUID.class));
                    m.put("action", rs.getString("action"));
                    m.put("targetType", rs.getString("target_type"));
                    m.put("targetId", rs.getString("target_id"));
                    m.put("reason", rs.getString("reason"));
                    m.put("payload", json.readTree(rs.getString("payload")));
                    m.put("adminPlayerId", rs.getObject("admin_player_id", UUID.class));
                    m.put("adminNickname", rs.getString("admin_nickname"));
                    m.put("createdAt", rs.getTimestamp("created_at").toInstant().toString());
                    return m;
                }).list();
    }

    private static String mask(String loginId) {
        if (loginId == null) {
            return null;
        }
        return loginId.length() <= 2 ? "**" : loginId.substring(0, 2) + "*".repeat(Math.min(loginId.length() - 2, 8));
    }

    private static UUID uuidOrNull(String s) {
        try {
            return s.length() == 36 ? UUID.fromString(s) : null;
        } catch (IllegalArgumentException e) {
            return null;
        }
    }
}
