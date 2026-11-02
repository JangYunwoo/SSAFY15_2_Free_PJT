package com.ssafy.seoulisland.admin.ga4;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 관리자 화면에서 보는 Google Analytics 4 숫자 (방문자 · 신규 · 다시 온 사람 · 세션 · 체류).
 *
 * <p>환경 변수 둘이 있어야 켜진다: {@code GA4_PROPERTY_ID} (숫자 속성 ID), {@code GA4_CREDENTIALS_FILE}
 * (서비스 계정 키 JSON 파일 경로, 그 계정을 GA4 속성에 '뷰어'로 추가). 없으면 {@code enabled:false} 만 돌려준다.
 * 같은 기간은 10분 동안 다시 묻지 않는다 (GA4 하루 할당량 보호). 키 · 토큰은 로그에 남기지 않는다.
 */
@Service
public class Ga4Service {

    private static final Logger log = LoggerFactory.getLogger(Ga4Service.class);
    static final Duration CACHE = Duration.ofMinutes(10);

    private final String propertyId;
    private final String credentialsFile;
    private final JsonMapper json;
    private final Clock clock;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
    private final Map<Integer, Cached> cache = new ConcurrentHashMap<>();
    private volatile String token;
    private volatile Instant tokenUntil = Instant.EPOCH;

    private record Cached(Map<String, Object> value, Instant at) {}

    public Ga4Service(@Value("${GA4_PROPERTY_ID:}") String propertyId, @Value("${GA4_CREDENTIALS_FILE:}") String credentialsFile,
                      JsonMapper json) {
        this.propertyId = propertyId == null ? "" : propertyId.trim();
        this.credentialsFile = credentialsFile == null ? "" : credentialsFile.trim();
        this.json = json;
        this.clock = Clock.systemUTC();
    }

    boolean enabled() {
        return propertyId.matches("\\d{1,20}") && !credentialsFile.isBlank();
    }

    public Map<String, Object> summary(int days) {
        if (!enabled()) {
            Map<String, Object> off = new LinkedHashMap<>();
            off.put("enabled", false);
            off.put("message", "구글 애널리틱스가 아직 연결되지 않았어요. 서버에 GA4_PROPERTY_ID 와 GA4_CREDENTIALS_FILE 을 넣으면 여기에 보여요.");
            return off;
        }
        Instant now = clock.instant();
        Cached hit = cache.get(days);
        if (hit != null && hit.at().plus(CACHE).isAfter(now)) {
            return hit.value();
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("enabled", true);
        out.put("days", days);
        out.putAll(Ga4Report.parse(runReport(days, now)));
        out.put("fetchedAt", now.toString());
        cache.put(days, new Cached(out, now));
        return out;
    }

    private JsonNode runReport(int days, Instant now) {
        String body = json.writeValueAsString(Ga4Report.request(days));
        HttpRequest req = HttpRequest.newBuilder(URI.create("https://analyticsdata.googleapis.com/v1beta/properties/" + propertyId + ":runReport"))
                .timeout(Duration.ofSeconds(15))
                .header("Authorization", "Bearer " + accessToken(now))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(body)).build();
        HttpResponse<String> res = send(req);
        if (res.statusCode() != 200) {
            log.warn("event=ga4_report_failed status={}", res.statusCode());
            throw new Ga4Exception("구글 애널리틱스에서 숫자를 받지 못했어요 (" + res.statusCode() + "). 서비스 계정이 속성 뷰어인지 확인해 주세요.");
        }
        return json.readTree(res.body());
    }

    private synchronized String accessToken(Instant now) {
        if (token != null && tokenUntil.isAfter(now.plusSeconds(60))) {
            return token;
        }
        Ga4Report.Account account;
        try {
            account = Ga4Report.Account.from(json.readTree(Files.readString(Path.of(credentialsFile))));
        } catch (java.io.IOException e) {
            throw new Ga4Exception("서비스 계정 키 파일을 읽지 못했어요 (GA4_CREDENTIALS_FILE).");
        } catch (IllegalArgumentException e) {
            throw new Ga4Exception(e.getMessage());
        }
        String form = "grant_type=" + URLEncoder.encode("urn:ietf:params:oauth:grant-type:jwt-bearer", StandardCharsets.UTF_8)
                + "&assertion=" + Ga4Report.jwt(account, now, json);
        HttpResponse<String> res = send(HttpRequest.newBuilder(URI.create(account.tokenUri())).timeout(Duration.ofSeconds(10))
                .header("Content-Type", "application/x-www-form-urlencoded").POST(HttpRequest.BodyPublishers.ofString(form)).build());
        if (res.statusCode() != 200) {
            log.warn("event=ga4_token_failed status={}", res.statusCode());
            throw new Ga4Exception("구글 로그인(서비스 계정)에 실패했어요 (" + res.statusCode() + ").");
        }
        JsonNode t = json.readTree(res.body());
        token = t.path("access_token").asString("");
        tokenUntil = now.plusSeconds(t.path("expires_in").asLong(3600));
        return token;
    }

    private HttpResponse<String> send(HttpRequest req) {
        try {
            return http.send(req, HttpResponse.BodyHandlers.ofString());
        } catch (java.io.IOException e) {
            throw new Ga4Exception("구글 애널리틱스에 연결하지 못했어요.");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new Ga4Exception("구글 애널리틱스 요청이 끊겼어요.");
        }
    }

    /** 화면에 보일 수 있는 글만 담는다 (키 · 토큰 · 응답 본문은 담지 않음) */
    static final class Ga4Exception extends RuntimeException {
        Ga4Exception(String message) {
            super(message);
        }
    }
}
