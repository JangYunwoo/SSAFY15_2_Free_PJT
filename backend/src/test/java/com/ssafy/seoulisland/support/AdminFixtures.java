package com.ssafy.seoulisland.support;

import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;

/** 관리자 API 테스트용: 관리자 · 일반 회원 세션과 CSRF 헤더. */
public final class AdminFixtures {

    private static final String PASSWORD = "testpassword1";

    private final ApiClient api;
    private final JdbcTemplate jdbc;

    public AdminFixtures(ApiClient api, JdbcTemplate jdbc) {
        this.api = api;
        this.jdbc = jdbc;
    }

    /** 세션 쿠키 · 플레이어 id · 계정 id */
    public record Who(String cookie, UUID playerId, UUID accountId, String loginId) {}

    public Who member() {
        return join(false);
    }

    /** 관리자 권한은 로그인할 때 계정 역할에서 붙지 않고 요청마다 DB 를 보지만, 순서를 실제와 같게 역할을 먼저 바꾼다. */
    public Who admin() {
        return join(true);
    }

    private Who join(boolean admin) {
        String uid = UUID.randomUUID().toString().substring(0, 8);
        String loginId = (admin ? "a" : "m") + uid;
        api.send("POST", "/api/v1/auth/signup", Map.of("loginId", loginId, "password", PASSWORD, "nickname", uid), null);
        UUID account = jdbc.queryForObject("SELECT account_id FROM auth_identities WHERE provider_subject = ?", UUID.class, loginId);
        if (admin) {
            jdbc.update("UPDATE accounts SET role = 'ADMIN' WHERE id = ?", account);
        }
        String cookie = api.send("POST", "/api/v1/auth/login", Map.of("loginId", loginId, "password", PASSWORD), null).cookie();
        UUID player = jdbc.queryForObject("SELECT id FROM players WHERE account_id = ?", UUID.class, account);
        return new Who(cookie, player, account, loginId);
    }

    /** 쿠키 + CSRF 헤더 */
    public Map<String, String> headers(Who who) {
        ApiClient.Res csrf = api.send("GET", "/api/v1/auth/csrf", null, who.cookie());
        Map<String, String> headers = new HashMap<>();
        headers.put("Cookie", who.cookie());
        headers.put(String.valueOf(csrf.body().get("headerName")), String.valueOf(csrf.body().get("token")));
        return headers;
    }

    /** CSRF 를 붙여 보낸다 (GET 도 그대로 동작). */
    public ApiClient.Res call(Who who, String method, String path, Object body) {
        return api.sendWithHeaders(method, path, body, headers(who));
    }
}
