package com.ssafy.seoulisland.admin;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;
import java.util.Arrays;
import java.util.UUID;
import java.util.function.Function;
import java.util.function.Supplier;
import java.util.regex.Pattern;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 관리자 위험 쓰기 재실행 안전 (9번 2-c, 기본안 D5 · D6).
 *
 * <p>헤더 {@code Idempotency-Key} 필수 (8~64자, {@code [A-Za-z0-9_-]}). 없거나 틀리면 400 {@code INVALID_REQUEST}
 * (details {@code {field: "Idempotency-Key"}}). 저장은 기존 {@link BusinessOperations} 그대로 — 실행자(관리자 플레이어)
 * 단위 · operation_type {@code ADMIN_*}: 같은 키 + 같은 본문 → 처음 응답 그대로, 같은 키 + 다른 본문 → 409
 * {@code IDEMPOTENCY_KEY_REUSED}. 같은 관리자의 같은 키 요청은 관리자 players 행 잠금으로 줄 세운다.
 * 동작이 예외로 끝나면 트랜잭션이 통째로 롤백돼 키도 남지 않는다 (고쳐서 같은 키로 다시 보낼 수 있다).
 */
@Component
public class AdminIdempotency {

    public static final String HEADER = "Idempotency-Key";
    private static final Pattern KEY = Pattern.compile("[A-Za-z0-9_-]{8,64}");

    private final JdbcClient db;
    private final BusinessOperations operations;
    private final JsonMapper json;

    public AdminIdempotency(JdbcClient db, BusinessOperations operations, JsonMapper json) {
        this.db = db;
        this.operations = operations;
        this.json = json;
    }

    /** 키 형식 검사. 맞으면 그대로 돌려준다. */
    public static String requireKey(String raw) {
        if (raw == null || !KEY.matcher(raw).matches()) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST,
                    "Idempotency-Key 헤더(영문 · 숫자 · _ - 8~64자)가 필요합니다.", "field", HEADER);
        }
        return raw;
    }

    /** 요청 지문: 대상 id 들 + 본문을 JSON 배열로 (null 허용). */
    public static Object request(Object... parts) {
        return Arrays.asList(parts);
    }

    /**
     * 한 번만 실행. {@code type} 은 {@code ADMIN_} 으로 시작 (business_operations.operation_type VARCHAR(40)).
     * 응답은 저장된 상태 코드 · 본문 그대로.
     */
    @Transactional
    public ResponseEntity<JsonNode> once(UUID admin, String type, String key, Object request, int status,
                                         Supplier<Object> action) {
        return once(admin, type, key, request, status, op -> action.get());
    }

    @Transactional
    public ResponseEntity<JsonNode> once(UUID admin, String type, String key, Object request, int status,
                                         Function<UUID, Object> action) {
        String k = requireKey(key);
        if (!type.startsWith("ADMIN_") || type.length() > 40) {
            throw new IllegalArgumentException("operation type must be ADMIN_* (<=40): " + type);
        }
        String fingerprint = json.writeValueAsString(request);
        // BusinessOperations 계약: 같은 트랜잭션에서 실행자 players 행을 먼저 잠근다
        db.sql("SELECT id FROM players WHERE id = ? FOR UPDATE").param(admin).query(UUID.class).single();
        BusinessOperations.Result r;
        try {
            r = operations.execute(admin, type, k, fingerprint, status, action);
        } catch (ApiProblem e) {
            // 관리자 경로가 admin 패키지 밖(racing · generation)에도 있어 전역 처리기가 아는 오류로 바꾼다
            if ("IDEMPOTENCY_KEY_REUSED".equals(e.code())) {
                throw ApiV1Exception.of(ErrorCode.IDEMPOTENCY_KEY_REUSED, e.getMessage());
            }
            throw e;
        }
        return ResponseEntity.status(r.status()).body(r.body());
    }
}
