package com.ssafy.seoulisland.admin.ga4;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.Signature;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** GA4 리포트: 서비스 계정 JWT · 요청 본문 · 응답 해석 (네트워크 없이) */
class Ga4ReportTest {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    /** PEM 머리 · 꼬리 줄 (----- BEGIN … -----) */
    private static String pemLine(String edge) {
        return "-".repeat(5) + edge + " PRIVATE KEY" + "-".repeat(5);
    }

    @Test
    @DisplayName("서비스 계정 JWT: RS256 서명이 공개 키로 맞고, 읽기 전용 범위 · 1시간 만료")
    void jwt() throws Exception {
        KeyPairGenerator gen = KeyPairGenerator.getInstance("RSA");
        gen.initialize(2048);
        KeyPair pair = gen.generateKeyPair();
        // 실행할 때마다 새로 만든 임시 키 (저장소에 키를 두지 않는다)
        String pem = pemLine("BEGIN") + "\n" + Base64.getMimeEncoder().encodeToString(pair.getPrivate().getEncoded())
                + "\n" + pemLine("END") + "\n";
        JsonNode key = JSON.readTree(JSON.writeValueAsString(Map.of("client_email", "ga@test.iam.gserviceaccount.com",
                "private_key", pem, "token_uri", "https://oauth2.googleapis.com/token")));
        Ga4Report.Account account = Ga4Report.Account.from(key);

        String jwt = Ga4Report.jwt(account, Instant.ofEpochSecond(1_000), JSON);
        String[] parts = jwt.split("\\.");
        assertThat(parts).hasSize(3);
        JsonNode claims = JSON.readTree(new String(Base64.getUrlDecoder().decode(parts[1]), StandardCharsets.UTF_8));
        assertThat(claims.path("iss").asString()).isEqualTo("ga@test.iam.gserviceaccount.com");
        assertThat(claims.path("scope").asString()).isEqualTo("https://www.googleapis.com/auth/analytics.readonly");
        assertThat(claims.path("exp").asLong() - claims.path("iat").asLong()).isEqualTo(3600);
        Signature verify = Signature.getInstance("SHA256withRSA");
        verify.initVerify(pair.getPublic());
        verify.update((parts[0] + "." + parts[1]).getBytes(StandardCharsets.UTF_8));
        assertThat(verify.verify(Base64.getUrlDecoder().decode(parts[2]))).isTrue();
    }

    @Test
    @DisplayName("키에 이메일이나 개인 키가 없으면 읽지 않는다")
    void 잘못된_키() {
        assertThatThrownBy(() -> Ga4Report.Account.from(JSON.readTree("{\"client_email\":\"x\"}")))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> Ga4Report.privateKey(pemLine("BEGIN") + "\nAAAA\n" + pemLine("END")))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    @DisplayName("요청: 어제까지 days 일, 날짜별 · 다섯 가지 숫자")
    @SuppressWarnings("unchecked")
    void 요청() {
        Map<String, Object> body = Ga4Report.request(7);
        assertThat((List<Map<String, Object>>) body.get("dateRanges")).containsExactly(Map.of("startDate", "7daysAgo", "endDate", "yesterday"));
        assertThat((List<Map<String, Object>>) body.get("metrics")).extracting(m -> m.get("name")).containsExactlyElementsOf(Ga4Report.METRICS);
    }

    @Test
    @DisplayName("응답 해석: 날짜 바꾸기 · 다시 온 사람 = 활성 − 신규 · 세션 가중 평균 · 빈 응답")
    @SuppressWarnings("unchecked")
    void 응답() {
        JsonNode res = JSON.readTree("""
                {"metricHeaders":[{"name":"activeUsers"},{"name":"newUsers"},{"name":"sessions"},{"name":"averageSessionDuration"},{"name":"engagementRate"}],
                 "rows":[
                  {"dimensionValues":[{"value":"20261031"}],"metricValues":[{"value":"10"},{"value":"4"},{"value":"20"},{"value":"300.4"},{"value":"0.5"}]},
                  {"dimensionValues":[{"value":"20261101"}],"metricValues":[{"value":"6"},{"value":"6"},{"value":"10"},{"value":"60"},{"value":"0.8"}]}
                 ]}
                """);
        Map<String, Object> out = Ga4Report.parse(res);
        List<Map<String, Object>> days = (List<Map<String, Object>>) out.get("days");
        assertThat(days.get(0)).containsEntry("day", "2026-10-31").containsEntry("returningUsers", 6L).containsEntry("avgSessionSec", 300L);
        assertThat(days.get(1)).containsEntry("returningUsers", 0L);
        Map<String, Object> totals = (Map<String, Object>) out.get("totals");
        assertThat(totals).containsEntry("activeUsers", 16L).containsEntry("newUsers", 10L).containsEntry("returningUsers", 6L)
                .containsEntry("returningRate", 0.375).containsEntry("sessions", 30L).containsEntry("avgSessionSec", 220L)
                .containsEntry("engagementRate", 0.6);

        Map<String, Object> empty = Ga4Report.parse(JSON.readTree("{}"));
        assertThat((List<?>) empty.get("days")).isEmpty();
        assertThat((Map<String, Object>) empty.get("totals")).containsEntry("returningRate", null).containsEntry("avgSessionSec", null);
    }

    @Test
    @DisplayName("연결 안 됨: 속성 ID 나 키 파일이 없으면 enabled:false 와 안내만 (구글에 묻지 않음)")
    void 꺼짐() {
        assertThat(new Ga4Service("", "", JSON).summary(7)).containsEntry("enabled", false).containsKey("message");
        assertThat(new Ga4Service("abc", "/x.json", JSON).summary(7)).containsEntry("enabled", false);
        assertThat(new Ga4Service("123", "", JSON).summary(7)).containsEntry("enabled", false);
    }
}
