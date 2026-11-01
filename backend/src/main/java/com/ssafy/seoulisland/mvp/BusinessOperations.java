package com.ssafy.seoulisland.mvp;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.UUID;
import java.util.function.Function;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 호출자는 같은 트랜잭션에서 actor의 players 행을 먼저 잠가야 한다. */
@Component
public class BusinessOperations {
    private final JdbcClient db;
    private final JsonMapper json;

    public BusinessOperations(JdbcClient db, JsonMapper json) { this.db = db; this.json = json; }

    public record Result(int status, JsonNode body) {}

    @Transactional(propagation = Propagation.MANDATORY)
    public Result execute(UUID player, String type, String key, String request, int status, Function<UUID, Object> action) {
        if (key == null || !key.matches("[A-Za-z0-9_.:-]{1,100}"))
            throw new ApiProblem(400, "INVALID_IDEMPOTENCY_KEY", "Idempotency-Key는 영문·숫자 및 _ . : - 1~100자입니다.");
        String fingerprint;
        try {
            fingerprint = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(request.getBytes(StandardCharsets.UTF_8)));
        } catch (java.security.NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
        var old = db.sql("""
            SELECT request_hash,response_status,response_body_json::text AS body FROM business_operations
            WHERE actor_player_id=? AND operation_type=? AND idempotency_key=?
            """).params(player, type, key).query(new org.springframework.jdbc.core.ColumnMapRowMapper()).optional();
        if (old.isPresent()) {
            if (!fingerprint.equals(old.get().get("request_hash")))
                throw new ApiProblem(409, "IDEMPOTENCY_KEY_REUSED", "같은 키를 다른 요청에 사용할 수 없습니다.");
            // 같은 키 재전송: 새로 바뀐 것이 없으니 관리자 감사 누락 검사에 "기록 없음이 정상" 으로 알린다
            com.ssafy.seoulisland.admin.AdminAuditLog.noChange();
            return new Result(((Number) old.get().get("response_status")).intValue(), json.readTree((String) old.get().get("body")));
        }
        UUID id = UUID.randomUUID();
        db.sql("INSERT INTO business_operations(id,actor_player_id,operation_type,idempotency_key,request_hash,status) VALUES(?,?,?,?,?,'STARTED')")
            .params(id, player, type, key, fingerprint).update();
        JsonNode body = json.valueToTree(action.apply(id));
        db.sql("UPDATE business_operations SET status='COMMITTED',response_status=?,response_body_json=CAST(? AS jsonb),completed_at=clock_timestamp() WHERE id=?")
            .params(status, json.writeValueAsString(body), id).update();
        return new Result(status, body);
    }
}
