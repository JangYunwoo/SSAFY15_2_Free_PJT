package com.ssafy.seoulisland.admin.ga4;

import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.PrivateKey;
import java.security.Signature;
import java.security.spec.PKCS8EncodedKeySpec;
import java.time.Instant;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * GA4 Data API 에 보낼 것 · 받은 것 다루기 (네트워크 없이 도는 부분, 테스트 대상).
 *
 * <ul>
 *   <li>서비스 계정 JWT (RS256) — Google OAuth 토큰 교환용</li>
 *   <li>runReport 요청 본문 (날짜별 activeUsers · newUsers · sessions · averageSessionDuration · engagementRate)</li>
 *   <li>응답 → 날짜별 줄 + 합계 (다시 온 사람 = 활성 − 신규)</li>
 * </ul>
 */
final class Ga4Report {

    static final String SCOPE = "https://www.googleapis.com/auth/analytics.readonly";
    static final List<String> METRICS = List.of("activeUsers", "newUsers", "sessions", "averageSessionDuration", "engagementRate");
    private static final Base64.Encoder URL = Base64.getUrlEncoder().withoutPadding();

    private Ga4Report() {}

    /** 서비스 계정 키(JSON)의 이메일 · 개인 키 · 토큰 주소 */
    record Account(String clientEmail, PrivateKey key, String tokenUri) {
        static Account from(JsonNode json) {
            String email = json.path("client_email").asString("");
            String pem = json.path("private_key").asString("");
            String tokenUri = json.path("token_uri").asString("https://oauth2.googleapis.com/token");
            if (email.isBlank() || pem.isBlank()) {
                throw new IllegalArgumentException("서비스 계정 키에 client_email · private_key 가 없어요");
            }
            return new Account(email, privateKey(pem), tokenUri);
        }
    }

    static PrivateKey privateKey(String pem) {
        // PEM 머리 · 꼬리 줄(----- … -----)과 공백을 지우면 base64 본문만 남는다
        String body = pem.replaceAll("-{5}[A-Z ]+-{5}", "").replaceAll("\\s", "");
        try {
            return KeyFactory.getInstance("RSA").generatePrivate(new PKCS8EncodedKeySpec(Base64.getDecoder().decode(body)));
        } catch (Exception e) {
            throw new IllegalArgumentException("서비스 계정 개인 키를 읽지 못했어요", e);
        }
    }

    /** OAuth 토큰 교환용 JWT (1시간) */
    static String jwt(Account account, Instant now, JsonMapper json) {
        String header = URL.encodeToString("{\"alg\":\"RS256\",\"typ\":\"JWT\"}".getBytes(StandardCharsets.UTF_8));
        Map<String, Object> claims = new LinkedHashMap<>();
        claims.put("iss", account.clientEmail());
        claims.put("scope", SCOPE);
        claims.put("aud", account.tokenUri());
        claims.put("iat", now.getEpochSecond());
        claims.put("exp", now.getEpochSecond() + 3600);
        String payload = URL.encodeToString(json.writeValueAsString(claims).getBytes(StandardCharsets.UTF_8));
        String signingInput = header + "." + payload;
        try {
            Signature sig = Signature.getInstance("SHA256withRSA");
            sig.initSign(account.key());
            sig.update(signingInput.getBytes(StandardCharsets.UTF_8));
            return signingInput + "." + URL.encodeToString(sig.sign());
        } catch (Exception e) {
            throw new IllegalStateException("JWT 서명에 실패했어요", e);
        }
    }

    /** 최근 days 일(어제까지) 날짜별 리포트 요청 본문 */
    static Map<String, Object> request(int days) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("dateRanges", List.of(Map.of("startDate", days + "daysAgo", "endDate", "yesterday")));
        body.put("dimensions", List.of(Map.of("name", "date")));
        body.put("metrics", METRICS.stream().map(m -> Map.of("name", m)).toList());
        body.put("orderBys", List.of(Map.of("dimension", Map.of("dimensionName", "date"))));
        return body;
    }

    /** runReport 응답 → { days: [...], totals: {...} } */
    static Map<String, Object> parse(JsonNode res) {
        List<String> names = new ArrayList<>();
        res.path("metricHeaders").forEach(h -> names.add(h.path("name").asString("")));
        List<Map<String, Object>> days = new ArrayList<>();
        long active = 0, fresh = 0, sessions = 0;
        double durationWeighted = 0, engagedWeighted = 0;
        for (JsonNode row : res.path("rows")) {
            String raw = row.path("dimensionValues").path(0).path("value").asString("");
            Map<String, Double> v = new LinkedHashMap<>();
            for (int i = 0; i < names.size(); i++) {
                v.put(names.get(i), number(row.path("metricValues").path(i).path("value").asString("0")));
            }
            long a = Math.round(v.getOrDefault("activeUsers", 0.0));
            long n = Math.round(v.getOrDefault("newUsers", 0.0));
            long s = Math.round(v.getOrDefault("sessions", 0.0));
            double avg = v.getOrDefault("averageSessionDuration", 0.0);
            double eng = v.getOrDefault("engagementRate", 0.0);
            Map<String, Object> d = new LinkedHashMap<>();
            d.put("day", day(raw));
            d.put("activeUsers", a);
            d.put("newUsers", n);
            d.put("returningUsers", Math.max(0, a - n));
            d.put("sessions", s);
            d.put("avgSessionSec", Math.round(avg));
            d.put("engagementRate", Math.round(eng * 10000) / 10000.0);
            days.add(d);
            active += a; fresh += n; sessions += s;
            durationWeighted += avg * s; engagedWeighted += eng * s;
        }
        Map<String, Object> totals = new LinkedHashMap<>();
        totals.put("activeUsers", active);
        totals.put("newUsers", fresh);
        totals.put("returningUsers", Math.max(0, active - fresh));
        totals.put("returningRate", active == 0 ? null : Math.round(Math.max(0, active - fresh) * 10000.0 / active) / 10000.0);
        totals.put("sessions", sessions);
        totals.put("avgSessionSec", sessions == 0 ? null : Math.round(durationWeighted / sessions));
        totals.put("engagementRate", sessions == 0 ? null : Math.round(engagedWeighted / sessions * 10000) / 10000.0);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("days", days);
        out.put("totals", totals);
        return out;
    }

    private static double number(String s) {
        try {
            return Double.parseDouble(s);
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    /** GA4 날짜 20261101 → 2026-11-01 */
    static String day(String yyyymmdd) {
        try {
            return LocalDate.parse(yyyymmdd, DateTimeFormatter.BASIC_ISO_DATE).toString();
        } catch (RuntimeException e) {
            return yyyymmdd;
        }
    }
}
