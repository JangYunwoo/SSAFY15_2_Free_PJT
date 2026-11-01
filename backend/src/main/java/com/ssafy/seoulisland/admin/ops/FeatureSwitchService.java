package com.ssafy.seoulisland.admin.ops;

import com.ssafy.seoulisland.admin.AdminAuditLog;
import com.ssafy.seoulisland.admin.AdminReason;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import tools.jackson.databind.JsonNode;

/**
 * 기능 스위치 바꾸기 · 되돌리기 · 목록 (9번 2-d). 기록은 {@code admin_actions} 한 행 (before/after) — 따로 이력 테이블 없음.
 *
 * <p>본문 값은 타입까지 서버가 다시 본다 ({@code enabled} 는 JSON 불리언만, {@code expectedVersion} 은 정수만).
 * 실행자는 세션에서만 — 본문의 {@code actor} · {@code updatedBy} 같은 값은 읽지 않는다.
 */
@Service
public class FeatureSwitchService {

    /** 기본안 D8: 만료는 7일 이내 (비우면 무기한) */
    static final Duration MAX_EXPIRY = Duration.ofDays(7);
    static final int MESSAGE_MAX = 200;

    private final JdbcClient db;
    private final AdminAuditLog audit;
    private final FeatureSwitches switches;
    private Clock clock = Clock.systemUTC();

    public FeatureSwitchService(JdbcClient db, AdminAuditLog audit, FeatureSwitches switches) {
        this.db = db;
        this.audit = audit;
        this.switches = switches;
    }

    record Stored(boolean enabled, Instant expiresAt, String message, String reason, UUID updatedBy, String updatedByName,
                  Instant updatedAt, int version) {}

    /** 모르는 code 는 400 */
    public static FeatureSwitch parse(String code) {
        return FeatureSwitch.parse(code).orElseThrow(() -> invalid("code", "모르는 기능 스위치예요."));
    }

    @Transactional(readOnly = true)
    public List<Map<String, Object>> list() {
        List<Map<String, Object>> out = new ArrayList<>();
        for (FeatureSwitch s : FeatureSwitch.values()) {
            out.add(view(s, stored(s)));
        }
        return out;
    }

    @Transactional
    public Map<String, Object> set(UUID admin, String rawCode, JsonNode body) {
        FeatureSwitch s = parse(rawCode);
        if (body == null || !body.isObject()) {
            throw invalid("body", "요청 본문이 필요해요.");
        }
        JsonNode enabledNode = body.get("enabled");
        if (enabledNode == null || !enabledNode.isBoolean()) {
            throw invalid("enabled", "켜기 · 끄기(true · false)를 골라 주세요.");
        }
        boolean enabled = enabledNode.booleanValue();
        Instant now = clock.instant();
        Instant expiresAt = expiresAt(body.get("expiresAt"), now);
        String message = message(body.get("message"));
        JsonNode reasonNode = body.get("reason");
        String reason = AdminReason.require(reasonNode != null && reasonNode.isString() ? reasonNode.stringValue() : null);
        JsonNode versionNode = body.get("expectedVersion");
        if (versionNode == null || !versionNode.isIntegralNumber() || !versionNode.canConvertToInt()) {
            throw invalid("expectedVersion", "화면이 본 버전(expectedVersion)이 필요해요.");
        }
        int expected = versionNode.intValue();

        lock(s);
        Optional<Stored> before = stored(s);
        int current = before.map(Stored::version).orElse(0);
        if (expected != current) {
            throw ApiV1Exception.detailed(ErrorCode.VERSION_CONFLICT,
                    "다른 관리자가 먼저 바꿨어요. 새로고침해 주세요.", "code", s.name(), "currentVersion", current);
        }
        db.sql("""
                INSERT INTO feature_switches (code, enabled, expires_at, message, reason, updated_by, updated_at, version)
                VALUES (?, ?, ?, ?, ?, ?, now(), 1)
                ON CONFLICT (code) DO UPDATE SET enabled = EXCLUDED.enabled, expires_at = EXCLUDED.expires_at,
                       message = EXCLUDED.message, reason = EXCLUDED.reason, updated_by = EXCLUDED.updated_by,
                       updated_at = now(), version = feature_switches.version + 1
                """).params(s.name(), enabled, expiresAt == null ? null : Timestamp.from(expiresAt), message, reason, admin)
                .update();
        Map<String, Object> after = new HashMap<>();
        after.put("enabled", enabled);
        after.put("expiresAt", expiresAt == null ? null : expiresAt.toString());
        after.put("message", message);
        audit.record(admin, "FEATURE_SWITCH_SET", "FEATURE_SWITCH", s.name(), reason,
                Map.of("before", before.map(FeatureSwitchService::auditState).orElseGet(() -> defaultState(s)), "after", after));
        refreshAfterCommit();
        return view(s, stored(s));
    }

    /** 행을 지워 기본값으로 되돌린다. 이미 기본값이면 200 changed:false (감사 없음) */
    @Transactional
    public Map<String, Object> reset(UUID admin, String rawCode, String rawReason) {
        FeatureSwitch s = parse(rawCode);
        String reason = AdminReason.require(rawReason);
        lock(s);
        Optional<Stored> before = stored(s);
        if (before.isEmpty()) {
            AdminAuditLog.noChange();
            Map<String, Object> same = view(s, before);
            same.put("changed", false);
            return same;
        }
        db.sql("DELETE FROM feature_switches WHERE code = ?").param(s.name()).update();
        audit.record(admin, "FEATURE_SWITCH_RESET", "FEATURE_SWITCH", s.name(), reason,
                Map.of("before", auditState(before.get()), "after", defaultState(s)));
        refreshAfterCommit();
        Map<String, Object> done = view(s, Optional.empty());
        done.put("changed", true);
        return done;
    }

    // ---------- 검사 ----------

    private static Instant expiresAt(JsonNode node, Instant now) {
        if (node == null || node.isNull()) {
            return null;
        }
        if (!node.isString()) {
            throw invalid("expiresAt", "만료 시각 형식이 맞지 않아요.");
        }
        Instant at;
        try {
            at = Instant.parse(node.stringValue());
        } catch (DateTimeParseException e) {
            throw invalid("expiresAt", "만료 시각 형식이 맞지 않아요.");
        }
        if (!at.isAfter(now) || at.isAfter(now.plus(MAX_EXPIRY))) {
            throw invalid("expiresAt", "만료 시각은 지금 뒤 7일 이내로 골라 주세요 (비우면 무기한).");
        }
        return at;
    }

    private static String message(JsonNode node) {
        if (node == null || node.isNull()) {
            return null;
        }
        if (!node.isString()) {
            throw invalid("message", "안내 문구는 글자로 넣어 주세요.");
        }
        String m = node.stringValue().strip();
        if (m.length() > MESSAGE_MAX) {
            throw invalid("message", "안내 문구는 200자까지예요.");
        }
        return m.isEmpty() ? null : m;
    }

    private static ApiV1Exception invalid(String field, String message) {
        return ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST, message, "field", field);
    }

    // ---------- 저장 ----------

    /** 두 관리자 동시: 행이 없을 수도 있어 코드 단위 advisory 잠금 */
    private void lock(FeatureSwitch s) {
        db.sql("SELECT pg_advisory_xact_lock(hashtext(?))").param("admin:FEATURE_SWITCH:" + s.name())
                .query((rs, i) -> 1).single();
    }

    private Optional<Stored> stored(FeatureSwitch s) {
        return db.sql("""
                SELECT f.enabled, f.expires_at, f.message, f.reason, f.updated_by, p.nickname, f.updated_at, f.version
                  FROM feature_switches f LEFT JOIN players p ON p.id = f.updated_by
                 WHERE f.code = ?
                """).param(s.name()).query((rs, i) -> new Stored(rs.getBoolean("enabled"),
                        rs.getTimestamp("expires_at") == null ? null : rs.getTimestamp("expires_at").toInstant(),
                        rs.getString("message"), rs.getString("reason"), rs.getObject("updated_by", UUID.class),
                        rs.getString("nickname"), rs.getTimestamp("updated_at").toInstant(), rs.getInt("version")))
                .optional();
    }

    private Map<String, Object> view(FeatureSwitch s, Optional<Stored> row) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("code", s.name());
        m.put("description", s.description());
        m.put("default", s.defaultOn());
        Stored r = row.orElse(null);
        boolean expired = r != null && r.expiresAt() != null && !r.expiresAt().isAfter(clock.instant());
        m.put("enabled", r == null ? s.defaultOn() : r.enabled());
        m.put("effective", r == null || expired ? s.defaultOn() : r.enabled());
        m.put("expiresAt", r == null || r.expiresAt() == null ? null : r.expiresAt().toString());
        m.put("message", r == null ? null : r.message());
        m.put("defaultMessage", s.defaultMessage());
        m.put("reason", r == null ? null : r.reason());
        m.put("updatedBy", r == null ? null : r.updatedBy());
        m.put("updatedByName", r == null ? null : r.updatedByName());
        m.put("updatedAt", r == null ? null : r.updatedAt().toString());
        m.put("version", r == null ? 0 : r.version());
        return m;
    }

    private static Map<String, Object> auditState(Stored r) {
        Map<String, Object> m = new HashMap<>();
        m.put("enabled", r.enabled());
        m.put("expiresAt", r.expiresAt() == null ? null : r.expiresAt().toString());
        m.put("message", r.message());
        return m;
    }

    private static Map<String, Object> defaultState(FeatureSwitch s) {
        Map<String, Object> m = new HashMap<>();
        m.put("enabled", s.defaultOn());
        m.put("default", true);
        return m;
    }

    /** 이 서버는 커밋 즉시 반영 (다른 서버는 1초 안에) */
    private void refreshAfterCommit() {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    switches.refresh();
                }
            });
        } else {
            switches.refresh();
        }
    }
}
