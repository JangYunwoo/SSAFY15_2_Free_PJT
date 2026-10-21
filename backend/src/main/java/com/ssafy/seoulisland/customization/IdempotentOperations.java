package com.ssafy.seoulisland.customization;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;

import org.springframework.jdbc.core.ColumnMapRowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * {@code Idempotency-Key} 처리 (docs/api/vehicle-customization-api.md §1.4).
 *
 * <p>저장소의 기존 {@code business_operations} 패턴을 그대로 쓴다. 같은 키 + 같은 요청이면 처음 응답을
 * 같은 status 로 돌려주고, 같은 키 + 다른 요청이면 {@code 409 IDEMPOTENCY_KEY_REUSED} 다.
 *
 * <p>행위자 players 행을 먼저 잠근다. 같은 사람의 멱등 요청은 줄을 서므로 같은 키 동시 요청이 둘 다
 * "처음"으로 보여 두 번 실행되는 일이 없다. 실패한 요청은 트랜잭션과 함께 기록도 사라지므로 같은 키로
 * 다시 시도할 수 있다.
 */
@Component
public class IdempotentOperations {

    public static final int KEY_MAX_LENGTH = 100;

    /** 처리 결과. {@code body} 는 응답 그대로 저장된다. */
    public record Reply(int status, Object body) {
    }

    public record Result(int status, JsonNode body) {
    }

    private final JdbcClient db;
    private final JsonMapper json;

    public IdempotentOperations(JdbcClient db, JsonMapper json) {
        this.db = db;
        this.json = json;
    }

    /**
     * @param request 요청을 구분하는 정본 문자열. SHA-256 으로만 저장한다.
     * @param action  처음 들어온 요청에서만 실행한다. 인자는 새 business_operations id.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public Result execute(UUID playerId, String type, String key, String request, Function<UUID, Reply> action) {
        String idempotencyKey = requireKey(key);
        db.sql("SELECT id FROM players WHERE id = ? FOR UPDATE").param(playerId).query(UUID.class).optional()
                .orElseThrow(ApiV1Exception::notFound);

        String fingerprint = sha256(request);
        var existing = db.sql("""
                SELECT request_hash, status, response_status, response_body_json::text AS body
                  FROM business_operations
                 WHERE actor_player_id = ? AND operation_type = ? AND idempotency_key = ?
                """).params(playerId, type, idempotencyKey).query(new ColumnMapRowMapper()).optional();
        if (existing.isPresent()) {
            Map<String, Object> old = existing.get();
            if (!fingerprint.equals(String.valueOf(old.get("request_hash")).trim())) {
                throw ApiV1Exception.detailed(ErrorCode.IDEMPOTENCY_KEY_REUSED,
                        "같은 키로 다른 요청을 보냈습니다.", "idempotencyKey", idempotencyKey);
            }
            if ("COMMITTED".equals(old.get("status")) && old.get("body") != null) {
                return new Result(((Number) old.get("response_status")).intValue(),
                        json.readTree((String) old.get("body")));
            }
            // players 행을 잠근 뒤라 여기 오는 경우는 없지만, 오면 두 번 실행하지 않고 멈춘다.
            throw ApiV1Exception.detailed(ErrorCode.ASSET_BUSY,
                    "같은 요청이 처리 중입니다. 잠시 뒤 다시 확인해 주세요.", "idempotencyKey", idempotencyKey);
        }

        UUID operationId = UUID.randomUUID();
        db.sql("""
                INSERT INTO business_operations (id, actor_player_id, operation_type, idempotency_key, request_hash, status)
                VALUES (?, ?, ?, ?, ?, 'STARTED')
                """).params(operationId, playerId, type, idempotencyKey, fingerprint).update();
        Reply reply = action.apply(operationId);
        JsonNode body = json.valueToTree(reply.body());
        db.sql("""
                UPDATE business_operations
                   SET status = 'COMMITTED', response_status = ?, response_body_json = CAST(? AS jsonb),
                       completed_at = clock_timestamp()
                 WHERE id = ?
                """).params(reply.status(), json.writeValueAsString(body), operationId).update();
        return new Result(reply.status(), body);
    }

    /** 헤더 규칙: 1..100자. 빈 값은 없는 것과 같다. */
    public static String requireKey(String key) {
        if (key == null || key.isBlank()) {
            throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST, "Idempotency-Key 헤더가 필요합니다.");
        }
        String trimmed = key.trim();
        if (trimmed.length() > KEY_MAX_LENGTH) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST,
                    "Idempotency-Key 는 1~100자입니다.", "maxLength", KEY_MAX_LENGTH);
        }
        return trimmed;
    }

    static String sha256(String value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 을 쓸 수 없습니다", e);
        }
    }
}
