package com.ssafy.seoulisland.admin.sanction;

import com.ssafy.seoulisland.admin.AdminReason;
import com.ssafy.seoulisland.admin.AdminAuditLog;
import com.ssafy.seoulisland.mail.MailService;
import com.ssafy.seoulisland.mvp.ApiProblem;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 제재 발급 · 해제 (docs/designs/admin-console.md §4). 경고 · 채팅 금지 · 이용 정지.
 *
 * <p>DB 에 쓰고 감사 로그 · 폰 메일을 같은 트랜잭션에 남긴 뒤, 커밋되면 {@link SanctionChanged} 로
 * 메모리 캐시를 고치고 정지면 세션 · 실시간 연결을 끊는다 ({@link SanctionEnforcer}).
 */
@Service
public class SanctionService {

    static final Set<String> TYPES = Set.of("WARNING", "CHAT_MUTE", "GAME_BAN");
    /** 최대 1년. 영구는 durationMinutes 를 비운다 */
    static final long MAX_MINUTES = 365L * 24 * 60;

    private final JdbcClient db;
    private final AdminAuditLog audit;
    private final MailService mail;
    private final ApplicationEventPublisher events;

    public SanctionService(JdbcClient db, AdminAuditLog audit, MailService mail, ApplicationEventPublisher events) {
        this.db = db;
        this.audit = audit;
        this.mail = mail;
        this.events = events;
    }

    /** 커밋된 뒤 집행하라는 신호 */
    public record SanctionChanged(UUID playerId, String type, boolean issued, String message) {}

    /** durationMinutes: null 이면 영구 (경고는 기간 없음) */
    public record Issue(String type, Long durationMinutes, String reason, String publicReason, UUID reportId) {}

    /** 새 끝 시각이 기존보다 이만큼은 길어야 연장으로 본다 (기간은 분 단위라 1분 안 차이는 같은 제재) */
    static final Duration EXTEND_MIN = Duration.ofMinutes(1);

    /**
     * 관리자 화면의 제재 발급 (9번 2-c). Idempotency-Key 는 컨트롤러가 {@code ADMIN_SANCTION} 으로 건다.
     * 대상 players 행을 잠근 뒤, 같은 종류의 유효 제재가 있고 새 끝 시각이 기존보다 길지 않으면 409
     * {@code SANCTION_ALREADY_ACTIVE} (details: 기존 제재 id · 끝 시각). 더 길면 새로 발급(연장). 경고는 유효 기간이 없어 이 규칙 밖.
     * 두 관리자가 동시에 눌러도 잠금 뒤 두 번째가 첫 번째 제재를 보고 409 가 된다.
     */
    @Transactional
    public Map<String, Object> issueDirect(UUID admin, UUID playerId, Issue in) {
        validate(in);
        db.sql("SELECT id FROM players WHERE id = ? FOR UPDATE").param(playerId).query(UUID.class).optional()
                .orElseThrow(() -> new ApiProblem(404, "NOT_FOUND", "플레이어를 찾을 수 없어요."));
        if (!in.type().equals("WARNING")) {
            Long minutes = in.durationMinutes();
            Instant newEnds = minutes == null ? null : Instant.now().plus(Duration.ofMinutes(minutes));
            record Active(UUID id, Instant endsAt) {}
            Active cur = db.sql("""
                    SELECT id, ends_at FROM sanctions
                     WHERE player_id = ? AND type = ? AND revoked_at IS NULL AND (ends_at IS NULL OR ends_at > now())
                     ORDER BY ends_at DESC NULLS FIRST LIMIT 1
                    """).params(playerId, in.type()).query((rs, n) -> new Active(rs.getObject(1, UUID.class),
                            rs.getTimestamp(2) == null ? null : rs.getTimestamp(2).toInstant())).optional().orElse(null);
            boolean longer = cur == null
                    || (cur.endsAt() != null && (newEnds == null || newEnds.isAfter(cur.endsAt().plus(EXTEND_MIN))));
            if (!longer) {
                Map<String, Object> details = new LinkedHashMap<>();
                details.put("sanctionId", cur.id().toString());
                details.put("endsAt", cur.endsAt() == null ? null : cur.endsAt().toString());
                throw new ApiProblem(409, "SANCTION_ALREADY_ACTIVE", "같은 종류의 제재가 이미 걸려 있어요. 더 길게 걸 때만 새로 발급돼요.", details);
            }
        }
        return issue(admin, playerId, in);
    }

    private static void validate(Issue in) {
        if (in == null || in.type() == null || !TYPES.contains(in.type())
                || (in.publicReason() != null && in.publicReason().length() > 200)) {
            throw new ApiProblem(400, "INVALID_REQUEST", "종류(WARNING · CHAT_MUTE · GAME_BAN)와 사유(500자)를 확인해 주세요.");
        }
        AdminReason.require(in.reason());
        Long minutes = in.type().equals("WARNING") ? null : in.durationMinutes();
        if (minutes != null && (minutes < 1 || minutes > MAX_MINUTES)) {
            throw new ApiProblem(400, "INVALID_REQUEST", "기간은 1분 ~ 1년이에요. 영구는 비워 두세요.");
        }
    }

    /** 신고 처리 등 서버 안에서 부르는 발급 (상태 규칙 없음: 신고 처리는 신고 상태로 한 번만). */
    @Transactional
    public Map<String, Object> issue(UUID admin, UUID playerId, Issue in) {
        validate(in);
        Long minutes = in.type().equals("WARNING") ? null : in.durationMinutes();
        if (!db.sql("SELECT EXISTS(SELECT 1 FROM players WHERE id = ?)").param(playerId).query(Boolean.class).single()) {
            throw new ApiProblem(404, "NOT_FOUND", "플레이어를 찾을 수 없어요.");
        }
        if (playerId.equals(admin)) {
            throw new ApiProblem(409, "SELF_SANCTION", "자기 자신은 제재할 수 없어요.");
        }
        Instant now = Instant.now();
        Instant ends = minutes == null ? null : now.plus(Duration.ofMinutes(minutes));
        String publicReason = in.publicReason() == null || in.publicReason().isBlank() ? null : in.publicReason().strip();
        UUID id = UUID.randomUUID();
        db.sql("""
                INSERT INTO sanctions (id, player_id, type, starts_at, ends_at, reason, public_reason, report_id, issued_by)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """).params(id, playerId, in.type(), Timestamp.from(now), ends == null ? null : Timestamp.from(ends),
                in.reason().strip(), publicReason, in.reportId(), admin).update();
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("type", in.type());
        payload.put("minutes", minutes);
        payload.put("sanctionId", id.toString());
        audit.record(admin, "SANCTION_ISSUE", "PLAYER", playerId, in.reason().strip(), payload);

        SanctionCache.Active a = new SanctionCache.Active(ends, publicReason);
        String until = SanctionCache.until(a);
        String body = switch (in.type()) {
            case "WARNING" -> "운영 정책 위반으로 경고를 받았어요.";
            case "CHAT_MUTE" -> "채팅이 제한됐어요 (" + until + ").";
            default -> "이용이 제한됐어요 (" + until + ").";
        } + (publicReason == null ? "" : " 사유: " + publicReason);
        mail.send(playerId, MailService.Kind.ADMIN_NOTICE, in.type().equals("WARNING") ? "운영 정책 경고" : "이용 제한 안내", body,
                Map.of("type", "SANCTION", "sanctionType", in.type()), "sanction:" + id);
        events.publishEvent(new SanctionChanged(playerId, in.type(), true,
                in.type().equals("GAME_BAN") ? SanctionCache.banMessage(a) : body));
        return view(id);
    }

    @Transactional
    public Map<String, Object> revoke(UUID admin, UUID sanctionId, String reason) {
        reason = AdminReason.require(reason);
        Map<String, Object> row = db.sql("""
                UPDATE sanctions SET revoked_at = now(), revoked_by = ?, revoke_reason = ?
                 WHERE id = ? AND revoked_at IS NULL
                RETURNING player_id, type
                """).params(admin, reason.strip(), sanctionId).query().listOfRows().stream().findFirst().orElse(null);
        if (row == null) {
            // 이미 풀린 제재 (두 번째 요청 · 다른 관리자가 먼저): 200 changed:false, 감사 · 메일 없음 (9번 2-c)
            if (!db.sql("SELECT EXISTS(SELECT 1 FROM sanctions WHERE id = ?)").param(sanctionId).query(Boolean.class).single()) {
                throw new ApiProblem(404, "NOT_FOUND", "해제할 제재가 없어요.");
            }
            AdminAuditLog.noChange();
            Map<String, Object> same = view(sanctionId);
            same.put("changed", false);
            return same;
        }
        UUID player = (UUID) row.get("player_id");
        String type = (String) row.get("type");
        audit.record(admin, "SANCTION_REVOKE", "PLAYER", player, reason.strip(),
                Map.of("type", type, "sanctionId", sanctionId.toString()));
        if (!type.equals("WARNING")) {
            mail.send(player, MailService.Kind.ADMIN_NOTICE, "이용 제한이 풀렸어요",
                    type.equals("CHAT_MUTE") ? "채팅 제한이 해제됐어요." : "이용 제한이 해제됐어요. 다시 들어올 수 있어요.",
                    Map.of("type", "SANCTION_REVOKED", "sanctionType", type), "sanction-revoke:" + sanctionId);
        }
        events.publishEvent(new SanctionChanged(player, type, false, null));
        Map<String, Object> done = view(sanctionId);
        done.put("changed", true);
        return done;
    }

    @Transactional(readOnly = true)
    public List<Map<String, Object>> history(UUID playerId) {
        return db.sql("SELECT id FROM sanctions WHERE player_id = ? ORDER BY created_at DESC LIMIT 50").param(playerId)
                .query(UUID.class).list().stream().map(this::view).toList();
    }

    private Map<String, Object> view(UUID id) {
        return db.sql("""
                SELECT s.id, s.player_id, s.type, s.starts_at, s.ends_at, s.reason, s.public_reason, s.report_id,
                       s.revoked_at, s.revoke_reason, s.created_at, i.nickname AS issued_by_name, r.nickname AS revoked_by_name,
                       (s.revoked_at IS NULL AND s.type <> 'WARNING' AND (s.ends_at IS NULL OR s.ends_at > now())) AS active
                  FROM sanctions s JOIN players i ON i.id = s.issued_by LEFT JOIN players r ON r.id = s.revoked_by
                 WHERE s.id = ?
                """).param(id).query((rs, n) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", rs.getObject("id", UUID.class));
                    m.put("playerId", rs.getObject("player_id", UUID.class));
                    m.put("type", rs.getString("type"));
                    m.put("active", rs.getBoolean("active"));
                    m.put("startsAt", iso(rs.getTimestamp("starts_at")));
                    m.put("endsAt", iso(rs.getTimestamp("ends_at")));
                    m.put("reason", rs.getString("reason"));
                    m.put("publicReason", rs.getString("public_reason"));
                    m.put("reportId", rs.getObject("report_id", UUID.class));
                    m.put("issuedBy", rs.getString("issued_by_name"));
                    m.put("revokedAt", iso(rs.getTimestamp("revoked_at")));
                    m.put("revokedBy", rs.getString("revoked_by_name"));
                    m.put("revokeReason", rs.getString("revoke_reason"));
                    m.put("createdAt", iso(rs.getTimestamp("created_at")));
                    return m;
                }).single();
    }

    private static String iso(Timestamp t) {
        return t == null ? null : t.toInstant().toString();
    }
}
