package com.ssafy.seoulisland.admin;

import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;

/**
 * 관리자 행동을 {@code admin_actions} 에 한 줄 남긴다 (고칠 수 없는 기록).
 *
 * <p>행동과 같은 트랜잭션에서 부른다. 행동이 롤백되면 기록도 남지 않고, 기록이 실패하면 행동도 롤백된다.
 */
@Component
public class AdminAuditLog {

    private final JdbcClient db;
    private final JsonMapper json;

    public AdminAuditLog(JdbcClient db, JsonMapper json) {
        this.db = db;
        this.json = json;
    }

    public record Entry(UUID adminPlayerId, String action, String targetType, String targetId, String reason,
                        Map<String, Object> payload, UUID businessOperationId, String requestIp) {}

    public UUID record(Entry e) {
        UUID id = UUID.randomUUID();
        db.sql("""
                INSERT INTO admin_actions (id, admin_player_id, action, target_type, target_id, reason, payload,
                                           business_operation_id, request_ip)
                VALUES (?, ?, ?, ?, ?, ?, ?::jsonb, ?, ?)
                """)
                .params(id, e.adminPlayerId(), e.action(), e.targetType(), e.targetId(), e.reason().trim(),
                        json.writeValueAsString(e.payload() == null ? Map.of() : e.payload()),
                        e.businessOperationId(), e.requestIp())
                .update();
        return id;
    }

    /** 계정 id 만 아는 곳(기존 관리자 API)에서 부른다. 그 계정의 플레이어로 남긴다. */
    public void recordForAccount(UUID accountId, String action, String targetType, Object targetId, String reason,
                                 Map<String, Object> payload) {
        int n = db.sql("""
                INSERT INTO admin_actions (admin_player_id, action, target_type, target_id, reason, payload)
                SELECT p.id, ?, ?, ?, ?, ?::jsonb FROM players p WHERE p.account_id = ?
                """)
                .params(action, targetType, targetId == null ? null : targetId.toString(), reason.trim(),
                        json.writeValueAsString(payload == null ? Map.of() : payload), accountId)
                .update();
        if (n != 1) {
            throw new IllegalStateException("admin player not found for account " + accountId);
        }
    }

    /** 사유 · 페이로드만 있는 간단한 기록. */
    public UUID record(UUID adminPlayerId, String action, String targetType, Object targetId, String reason,
                       Map<String, Object> payload) {
        return record(new Entry(adminPlayerId, action, targetType, targetId == null ? null : targetId.toString(),
                reason, payload, null, null));
    }
}
