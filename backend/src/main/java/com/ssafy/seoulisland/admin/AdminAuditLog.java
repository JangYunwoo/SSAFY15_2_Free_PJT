package com.ssafy.seoulisland.admin;

import com.ssafy.seoulisland.global.request.RequestId;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import java.util.UUID;
import org.slf4j.MDC;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.web.context.request.RequestAttributes;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;
import tools.jackson.databind.json.JsonMapper;

/**
 * 관리자 행동을 {@code admin_actions} 에 한 줄 남긴다 (고칠 수 없는 기록).
 *
 * <p>행동과 같은 트랜잭션에서 부른다. 행동이 롤백되면 기록도 남지 않고, 기록이 실패하면 행동도 롤백된다.
 *
 * <p>요청 ID ({@link RequestId}, 응답 헤더 {@code X-Request-Id} 와 같은 값) 와 IP 는 여기서 스스로 채운다
 * (호출자가 넘긴 IP 가 있으면 그 값이 먼저). 요청 밖(스케줄러) 호출은 둘 다 NULL.
 * 기록할 때마다 요청 속성 {@link #COUNT_ATTR} 을 올려 {@link AdminPathInterceptor} 가 누락을 잡게 한다.
 */
@Component
public class AdminAuditLog {

    /** 이 요청에서 남긴 감사 행 수 */
    public static final String COUNT_ATTR = "admin.audit.count";
    /** 바뀐 것이 없어 기록이 없는 것이 정상 (changed:false · 재전송 응답) */
    public static final String NO_CHANGE_ATTR = "admin.audit.noChange";

    private static final int IP_MAX = 64;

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
                                           business_operation_id, request_ip, request_id)
                VALUES (?, ?, ?, ?, ?, ?, ?::jsonb, ?, ?, ?)
                """)
                .params(id, e.adminPlayerId(), e.action(), e.targetType(), e.targetId(), e.reason().trim(),
                        json.writeValueAsString(e.payload() == null ? Map.of() : e.payload()),
                        e.businessOperationId(), ip(e.requestIp()), requestId())
                .update();
        counted();
        return id;
    }

    /** 계정 id 만 아는 곳(기존 관리자 API)에서 부른다. 그 계정의 플레이어로 남긴다. */
    public void recordForAccount(UUID accountId, String action, String targetType, Object targetId, String reason,
                                 Map<String, Object> payload) {
        int n = db.sql("""
                INSERT INTO admin_actions (admin_player_id, action, target_type, target_id, reason, payload, request_ip, request_id)
                SELECT p.id, ?, ?, ?, ?, ?::jsonb, ?, ? FROM players p WHERE p.account_id = ?
                """)
                .params(action, targetType, targetId == null ? null : targetId.toString(), reason.trim(),
                        json.writeValueAsString(payload == null ? Map.of() : payload), ip(null), requestId(), accountId)
                .update();
        if (n != 1) {
            throw new IllegalStateException("admin player not found for account " + accountId);
        }
        counted();
    }

    /** 사유 · 페이로드만 있는 간단한 기록. */
    public UUID record(UUID adminPlayerId, String action, String targetType, Object targetId, String reason,
                       Map<String, Object> payload) {
        return record(new Entry(adminPlayerId, action, targetType, targetId == null ? null : targetId.toString(),
                reason, payload, null, null));
    }

    /**
     * 관리자 쓰기가 바뀐 것 없이 끝남 (응답 {@code changed:false} · 같은 키 재전송 응답). 기록 없음이 정상이라고 표시한다.
     * 요청 밖에서 부르면 아무 일도 안 한다.
     */
    public static void noChange() {
        RequestAttributes attrs = RequestContextHolder.getRequestAttributes();
        if (attrs != null) {
            attrs.setAttribute(NO_CHANGE_ATTR, Boolean.TRUE, RequestAttributes.SCOPE_REQUEST);
        }
    }

    /**
     * 감사 행을 이 요청 스레드가 아니라 다른 곳(배틀 강제 종료: arena 의 저장 스레드)이 같은 요청 id 로 남겼고, 저장을 확인했다.
     * 누락 검사가 거짓 경보를 내지 않게 셈만 올린다.
     */
    public static void recordedElsewhere() {
        counted();
    }

    /** 이 요청의 요청 id (다른 노드에 넘겨 감사 행에 남길 때). 요청 밖이면 null */
    public static String currentRequestId() {
        return requestId();
    }

    /** 이 요청의 IP ({@code X-Forwarded-For} 첫 값 → remoteAddr). 요청 밖이면 null */
    public static String currentIp() {
        return ip(null);
    }

    private static void counted() {
        RequestAttributes attrs = RequestContextHolder.getRequestAttributes();
        if (attrs == null) {
            return;
        }
        Object n = attrs.getAttribute(COUNT_ATTR, RequestAttributes.SCOPE_REQUEST);
        attrs.setAttribute(COUNT_ATTR, (n instanceof Integer i ? i : 0) + 1, RequestAttributes.SCOPE_REQUEST);
    }

    /** 요청 안이면 {@link RequestId} 값, 밖이면 NULL ({@link RequestId#current()} 처럼 새로 만들지 않는다). */
    static String requestId() {
        if (RequestContextHolder.getRequestAttributes() == null) {
            return null;
        }
        return MDC.get(RequestId.MDC_KEY);
    }

    /** 호출자가 넘긴 IP 가 먼저. 없으면 {@code X-Forwarded-For} 첫 값 → remoteAddr. 요청 밖이면 NULL. */
    static String ip(String given) {
        String ip = given;
        if (ip == null || ip.isBlank()) {
            ip = null;
            if (RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes sra) {
                HttpServletRequest req = sra.getRequest();
                String xff = req.getHeader("X-Forwarded-For");
                if (xff != null && !xff.isBlank()) {
                    ip = xff.split(",", 2)[0].strip();
                }
                if (ip == null || ip.isEmpty()) {
                    ip = req.getRemoteAddr();
                }
            }
        }
        if (ip == null || ip.isBlank()) {
            return null;
        }
        return ip.length() > IP_MAX ? ip.substring(0, IP_MAX) : ip;
    }
}
