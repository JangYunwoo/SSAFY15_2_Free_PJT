package com.ssafy.seoulisland.support;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.HexFormat;
import java.util.Map;
import java.util.UUID;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * 테스트용 HTTP 클라이언트.
 *
 * <p>MockMvc 가 아니라 진짜 서버를 두드린다. 보안 필터 · 세션 저장 · presigned URL 같은
 * "실제로 나가는 경로"를 그대로 지나야 잡히는 결함이 있기 때문이다
 * (예: ERROR_LOG ERR-20261019-006).
 */
public final class ApiClient {

    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final TypeReference<Map<String, Object>> MAP = new TypeReference<>() {
    };

    private final HttpClient client = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .build();

    private final String base;

    public ApiClient(int port) {
        this.base = "http://localhost:" + port;
    }

    /** 응답 한 건. {@code cookie} 는 Set-Cookie 로 받은 세션 쿠키(없으면 null). */
    public record Res(int status, Map<String, Object> body, String cookie) {

        @SuppressWarnings("unchecked")
        public Map<String, Object> child(String key) {
            return (Map<String, Object>) body.get(key);
        }

        @SuppressWarnings("unchecked")
        public java.util.List<Object> list(String key) {
            return (java.util.List<Object>) body.get(key);
        }

        /** 공통 오류 봉투의 details */
        @SuppressWarnings("unchecked")
        public Map<String, Object> details() {
            Object details = body.get("details");
            return details == null ? Map.of() : (Map<String, Object>) details;
        }

        public String code() {
            return String.valueOf(body.get("code"));
        }
    }

    public Res send(String method, String path, Object body, String cookie) {
        HttpRequest.BodyPublisher payload = body == null
                ? HttpRequest.BodyPublishers.noBody()
                : HttpRequest.BodyPublishers.ofString(JSON.writeValueAsString(body));
        HttpRequest.Builder request = HttpRequest.newBuilder()
                .uri(URI.create(base + path))
                .timeout(Duration.ofSeconds(30))
                .header("Content-Type", "application/json")
                .method(method, payload);
        if (cookie != null) {
            request.header("Cookie", cookie);
        }
        return exchange(request);
    }

    /** worker 내부 API 처럼 세션이 아니라 전용 헤더로 인증하는 경로용. */
    public Res sendWithHeaders(String method, String path, Object body, Map<String, String> headers) {
        HttpRequest.BodyPublisher payload = body == null
                ? HttpRequest.BodyPublishers.noBody()
                : HttpRequest.BodyPublishers.ofString(JSON.writeValueAsString(body));
        HttpRequest.Builder request = HttpRequest.newBuilder()
                .uri(URI.create(base + path))
                .timeout(Duration.ofSeconds(30))
                .header("Content-Type", "application/json")
                .method(method, payload);
        headers.forEach(request::header);
        return exchange(request);
    }

    /** presigned URL 로 바이트를 직접 올린다. API 서버를 거치지 않는 경로다. */
    public int uploadTo(String url, String method, Map<String, String> requiredHeaders, byte[] body) {
        HttpRequest.Builder request = HttpRequest.newBuilder(URI.create(url))
                .method(method, HttpRequest.BodyPublishers.ofByteArray(body))
                .timeout(Duration.ofSeconds(30));
        requiredHeaders.forEach((name, value) -> {
            // Content-Length 는 HttpClient 가 직접 정한다 (수동 지정 불가)
            if (!name.equalsIgnoreCase("content-length")) {
                request.header(name, value);
            }
        });
        try {
            return client.send(request.build(), HttpResponse.BodyHandlers.discarding()).statusCode();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException(e);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    /** 새 사용자를 만들고 세션 쿠키를 돌려준다. */
    public String newSession() {
        String uid = UUID.randomUUID().toString().substring(0, 8);
        String loginId = "t" + uid;
        String password = "testpassword1";
        send("POST", "/api/v1/auth/signup",
                Map.of("loginId", loginId, "password", password, "nickname", uid), null);
        Res login = send("POST", "/api/v1/auth/login",
                Map.of("loginId", loginId, "password", password), null);
        if (login.cookie() == null) {
            throw new IllegalStateException("로그인 실패: " + login.body());
        }
        return login.cookie();
    }

    public static String sha256(byte[] body) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(body));
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private Res exchange(HttpRequest.Builder request) {
        try {
            HttpResponse<String> response = client.send(request.build(), HttpResponse.BodyHandlers.ofString());
            Map<String, Object> parsed = response.body() == null || response.body().isBlank()
                    ? Map.of()
                    : JSON.readValue(response.body(), MAP);
            String session = response.headers().allValues("Set-Cookie").stream()
                    .filter(value -> value.startsWith("SEOULISLAND_SESSION="))
                    .map(value -> {
                        int end = value.indexOf(';');
                        return end < 0 ? value : value.substring(0, end);
                    })
                    .findFirst()
                    .orElse(null);
            return new Res(response.statusCode(), parsed, session);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException(e);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }
}
