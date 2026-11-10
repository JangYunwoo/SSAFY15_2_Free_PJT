package com.ssafy.seoulisland;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.identity.auth.GitLabAccountService;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * 로그인 흐름을 실제 서블릿 스택으로 확인한다.
 *
 * <p>MockMvc 가 아니라 랜덤 포트의 진짜 서버를 쓴다. Spring Session JDBC 가 세션을
 * {@code spring_session} 에 실제로 넣어 봐야 하기 때문이다. 이 테스트가 없을 때
 * {@code Authentication.getName()} 이 레코드 {@code toString()} 을 돌려주는 바람에
 * {@code principal_name VARCHAR(100)} 을 넘겨 로그인이 500 으로 깨졌다
 * (ERROR_LOG ERR-20261019-006). MockMvc 테스트로는 잡히지 않는다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class AuthFlowTest {

    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final TypeReference<Map<String, Object>> MAP = new TypeReference<>() {
    };

    private final HttpClient client = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .build();

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private GitLabAccountService gitLabAccounts;

    /** 전체 테스트를 여러 번 돌려도 서로 간섭하지 않도록 매번 새 아이디를 쓴다. */
    private static String uniqueSuffix() {
        return UUID.randomUUID().toString().substring(0, 8);
    }

    /** 닉네임도 전역 UNIQUE 다. 8자 제한에 맞춰 매번 새 값을 만든다. */
    private static String uniqueNickname() {
        return uniqueSuffix();
    }

    @Test
    @DisplayName("가입하고 로그인하면 세션이 저장되고 내 정보를 읽을 수 있다")
    void 가입_로그인_조회_로그아웃() {
        String loginId = "drv" + uniqueSuffix();
        String nickname = uniqueNickname();
        String password = "carcarcar1";

        Res signup = send("POST", "/api/v1/auth/signup",
                Map.of("loginId", loginId, "password", password, "nickname", nickname), null);
        assertThat(signup.status()).isEqualTo(201);
        Map<String, Object> created = signup.child("player");
        assertThat(created.get("nickname")).isEqualTo(nickname);
        assertThat(((Number) created.get("coinBalance")).longValue()).isZero();
        String playerId = (String) created.get("id");

        Res login = send("POST", "/api/v1/auth/login",
                Map.of("loginId", loginId, "password", password), null);
        assertThat(login.status()).isEqualTo(200);
        assertThat(login.cookie()).as("로그인은 세션 쿠키를 내려야 한다").isNotNull();
        assertThat(login.setCookie()).as("브라우저를 닫아도 서버 세션만큼 쿠키가 남아야 한다")
                .contains("Max-Age=" + Duration.ofDays(7).toSeconds());
        Res session = send("GET", "/api/v1/auth/session", null, login.cookie());
        assertThat(session.status()).isEqualTo(200);
        assertThat(session.body().get("authenticated")).isEqualTo(true);

        // 세션이 메모리가 아니라 DB 에 저장되어야 한다. principal_name 길이 제한도 여기서 걸린다.
        Integer stored = jdbc.queryForObject(
                "SELECT count(*) FROM spring_session WHERE principal_name = ?", Integer.class, playerId);
        assertThat(stored).as("세션이 spring_session 에 저장되어야 한다").isEqualTo(1);

        Res me = send("GET", "/api/v1/me", null, login.cookie());
        assertThat(me.status()).isEqualTo(200);
        assertThat(me.child("player").get("id")).isEqualTo(playerId);
        assertThat(me.child("account").get("role")).isEqualTo("USER");

        Res logout = send("POST", "/api/v1/auth/logout", null, login.cookie());
        assertThat(logout.status()).isEqualTo(204);

        Res afterLogoutSession = send("GET", "/api/v1/auth/session", null, login.cookie());
        assertThat(afterLogoutSession.status()).isEqualTo(200);
        assertThat(afterLogoutSession.body().get("authenticated")).isEqualTo(false);

        Res afterLogout = send("GET", "/api/v1/me", null, login.cookie());
        assertThat(afterLogout.status()).isEqualTo(401);
    }

    @Test
    @DisplayName("로그인하지 않으면 내 정보는 401 과 공통 오류 형식을 돌려준다")
    void 비로그인_조회는_401() {
        Res session = send("GET", "/api/v1/auth/session", null, null);
        assertThat(session.status()).isEqualTo(200);
        assertThat(session.body().get("authenticated")).isEqualTo(false);

        Res me = send("GET", "/api/v1/me", null, null);

        assertThat(me.status()).isEqualTo(401);
        assertThat(me.body()).containsKeys("code", "message", "requestId", "details");
        assertThat(me.body().get("code")).isEqualTo("AUTH_REQUIRED");
        assertThat((String) me.body().get("requestId")).isNotBlank();
    }

    @Test
    @DisplayName("가입 때 닉네임을 생략하고 주민 만들기에서 중복 확인 후 확정한다")
    void signupWithoutNicknameAndCheckAvailability() {
        String loginId = "new" + uniqueSuffix();
        Res signup = send("POST", "/api/v1/auth/signup",
                Map.of("loginId", loginId, "password", "carcarcar1"), null);
        assertThat(signup.status()).isEqualTo(201);
        assertThat(signup.child("player").get("nicknamePending")).isEqualTo(true);

        Res login = send("POST", "/api/v1/auth/login",
                Map.of("loginId", loginId, "password", "carcarcar1"), null);
        String cookie = login.cookie();
        String chosen = uniqueNickname();
        Res available = send("GET", "/api/v1/me/onboarding/nickname-availability?nickname=" + chosen, null, cookie);
        assertThat(available.body().get("available")).isEqualTo(true);
        Res csrf = send("GET", "/api/v1/auth/csrf", null, cookie);
        Map<String, String> header = Map.of((String) csrf.body().get("headerName"), (String) csrf.body().get("token"));
        Res renamed = send("PATCH", "/api/v1/me/onboarding/nickname", Map.of("nickname", chosen), cookie, header);
        assertThat(renamed.status()).isEqualTo(200);
        assertThat(renamed.child("player").get("nicknamePending")).isEqualTo(false);

        String otherId = "new" + uniqueSuffix();
        Res other = send("POST", "/api/v1/auth/signup",
                Map.of("loginId", otherId, "password", "carcarcar1"), null);
        assertThat(other.status()).isEqualTo(201);
        Res otherLogin = send("POST", "/api/v1/auth/login",
                Map.of("loginId", otherId, "password", "carcarcar1"), null);
        assertThat(send("GET", "/api/v1/me/onboarding/nickname-availability?nickname=" + chosen, null,
                otherLogin.cookie()).body().get("available")).isEqualTo(false);
        assertThat(send("GET", "/api/v1/me/onboarding/nickname-availability?nickname=" + chosen, null,
                cookie).body().get("available")).isEqualTo(true); // 자기 이름은 사용 가능
        Res otherCsrf = send("GET", "/api/v1/auth/csrf", null, otherLogin.cookie());
        Map<String, String> otherHeader = Map.of((String) otherCsrf.body().get("headerName"),
                (String) otherCsrf.body().get("token"));
        Res taken = send("PATCH", "/api/v1/me/onboarding/nickname", Map.of("nickname", chosen),
                otherLogin.cookie(), otherHeader);
        assertThat(taken.status()).isEqualTo(409);
    }

    @Test
    @DisplayName("없는 아이디와 틀린 비밀번호는 구분되지 않는다")
    void 로그인_실패는_같은_응답() {
        String loginId = "drv" + uniqueSuffix();
        String nickname = uniqueNickname();
        send("POST", "/api/v1/auth/signup",
                Map.of("loginId", loginId, "password", "carcarcar1", "nickname", nickname), null);

        Res wrongPassword = send("POST", "/api/v1/auth/login",
                Map.of("loginId", loginId, "password", "totallywrong9"), null);
        Res unknownId = send("POST", "/api/v1/auth/login",
                Map.of("loginId", "nope" + uniqueSuffix(), "password", "totallywrong9"), null);

        assertThat(wrongPassword.status()).isEqualTo(401);
        assertThat(unknownId.status()).isEqualTo(wrongPassword.status());
        assertThat(unknownId.body().get("code")).isEqualTo(wrongPassword.body().get("code"));
        assertThat(unknownId.body().get("message")).isEqualTo(wrongPassword.body().get("message"));
    }

    @Test
    @DisplayName("이미 쓰는 아이디로는 가입할 수 없다")
    void 아이디_중복은_409() {
        String loginId = "drv" + uniqueSuffix();
        String nickname = uniqueNickname();
        send("POST", "/api/v1/auth/signup",
                Map.of("loginId", loginId, "password", "carcarcar1", "nickname", nickname), null);

        Res again = send("POST", "/api/v1/auth/signup",
                Map.of("loginId", loginId, "password", "carcarcar1", "nickname", uniqueNickname()), null);

        assertThat(again.status()).isEqualTo(409);
        assertThat(again.body().get("code")).isEqualTo("ALREADY_CLAIMED");
    }

    @Test
    @DisplayName("비밀번호 원문은 저장하지 않는다")
    void 비밀번호는_해시로만_저장된다() {
        String loginId = "drv" + uniqueSuffix();
        String nickname = uniqueNickname();
        String password = "carcarcar1";
        send("POST", "/api/v1/auth/signup",
                Map.of("loginId", loginId, "password", password, "nickname", nickname), null);

        String hash = jdbc.queryForObject(
                "SELECT password_hash FROM auth_identities WHERE provider = 'LOCAL' AND provider_subject = ?",
                String.class, loginId);

        assertThat(hash).doesNotContain(password);
        assertThat(hash).startsWith("{");
    }

    @Test
    @DisplayName("닉네임 변경은 10000냥을 원장에 남기며 중복과 잔액 부족을 거절한다")
    void paidNicknameChange() {
        String suffix = uniqueSuffix();
        String loginId = "nick" + suffix;
        String oldNickname = suffix;
        String takenNickname = uniqueNickname();
        send("POST", "/api/v1/auth/signup",
                Map.of("loginId", loginId, "password", "carcarcar1", "nickname", oldNickname), null);
        send("POST", "/api/v1/auth/signup",
                Map.of("loginId", "take" + uniqueSuffix(), "password", "carcarcar1", "nickname", takenNickname), null);
        Res login = send("POST", "/api/v1/auth/login",
                Map.of("loginId", loginId, "password", "carcarcar1"), null);
        String playerId = (String) login.child("player").get("id");
        jdbc.update("UPDATE players SET coin_balance=15000 WHERE id=?::uuid", playerId);
        jdbc.update("INSERT INTO player_customization(player_id,base_look) VALUES (?::uuid,'{\"gender\":\"m\"}'::jsonb)", playerId);
        Res csrf = send("GET", "/api/v1/auth/csrf", null, login.cookie());
        Map<String, String> header = Map.of((String) csrf.body().get("headerName"), (String) csrf.body().get("token"));

        String changed = "n" + suffix.substring(0, 7);
        Res freeBypass = send("PATCH", "/api/v1/me/onboarding/nickname", Map.of("nickname", changed), login.cookie(), header);
        assertThat(freeBypass.status()).isEqualTo(422);
        Res noKey = send("PATCH", "/api/v1/me/nickname", Map.of("nickname", changed), login.cookie(), header);
        assertThat(noKey.status()).as("Idempotency-Key 필수").isEqualTo(400);
        Map<String, String> once = withKey(header, "rename-1");
        Res success = send("PATCH", "/api/v1/me/nickname", Map.of("nickname", changed), login.cookie(), once);
        assertThat(success.status()).isEqualTo(200);
        assertThat(success.child("player").get("nickname")).isEqualTo(changed);
        assertThat(((Number) success.child("player").get("coinBalance")).longValue()).isEqualTo(5_000);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id=?::uuid AND reason_type='NICKNAME_CHANGE' AND amount=-10000",
                Integer.class, playerId)).isEqualTo(1);
        // 같은 키 재전송: 같은 응답 · 원장 1행 (13번 9-4)
        Res replay = send("PATCH", "/api/v1/me/nickname", Map.of("nickname", changed), login.cookie(), once);
        assertThat(replay.status()).isEqualTo(200);
        assertThat(replay.child("player").get("nickname")).isEqualTo(changed);
        assertThat(((Number) replay.child("player").get("coinBalance")).longValue()).isEqualTo(5_000);
        // 같은 키 다른 이름 → 409, 원장 · 이름 그대로
        Res reused = send("PATCH", "/api/v1/me/nickname", Map.of("nickname", "z" + suffix.substring(0, 7)), login.cookie(), once);
        assertThat(reused.status()).isEqualTo(409);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id=?::uuid AND reason_type='NICKNAME_CHANGE'",
                Integer.class, playerId)).isEqualTo(1);
        // 본문에 가격 · 잔액을 끼워도 서버 값 (10,000) — 알 수 없는 필드는 무시되거나 거절, 어느 쪽이든 차감은 10,000
        Res forged = send("PATCH", "/api/v1/me/nickname", Map.of("nickname", changed, "price", 1, "coinBalance", 999_999),
                login.cookie(), withKey(header, "rename-forged"));
        assertThat(forged.status()).isIn(200, 400);
        assertThat(jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?::uuid", Long.class, playerId)).as("같은 이름은 무료").isEqualTo(5_000);

        Res duplicate = send("PATCH", "/api/v1/me/nickname", Map.of("nickname", takenNickname), login.cookie(), withKey(header, "rename-dup"));
        assertThat(duplicate.status()).isEqualTo(409);
        assertThat(jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?::uuid", Long.class, playerId)).isEqualTo(5_000);

        Res poor = send("PATCH", "/api/v1/me/nickname", Map.of("nickname", "x" + suffix.substring(0, 7)), login.cookie(), withKey(header, "rename-poor"));
        assertThat(poor.status()).as("잔액 부족은 422 (500 아님)").isEqualTo(422);
        assertThat(jdbc.queryForObject("SELECT nickname FROM players WHERE id=?::uuid", String.class, playerId)).isEqualTo(changed);
        assertThat(jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?::uuid", Long.class, playerId)).isEqualTo(5_000);
    }

    private static Map<String, String> withKey(Map<String, String> headers, String key) {
        Map<String, String> m = new java.util.HashMap<>(headers);
        m.put("Idempotency-Key", key);
        return m;
    }

    @Test
    @DisplayName("한글 닉네임: 가입 · 주민 만들기 무료 변경 · 다시 로그인 · 내 정보가 모두 된다")
    void koreanNickname() {
        String suffix = uniqueSuffix();
        String loginId = "kor" + suffix;
        Res signup = send("POST", "/api/v1/auth/signup",
                Map.of("loginId", loginId, "password", "carcarcar1", "nickname", "가" + suffix.substring(0, 6)), null);
        assertThat(signup.status()).isEqualTo(201);
        Res login = send("POST", "/api/v1/auth/login", Map.of("loginId", loginId, "password", "carcarcar1"), null);
        assertThat(login.status()).isEqualTo(200);
        Res csrf = send("GET", "/api/v1/auth/csrf", null, login.cookie());
        Map<String, String> header = Map.of((String) csrf.body().get("headerName"), (String) csrf.body().get("token"));
        String korean = "한글" + suffix.substring(0, 4);
        Res renamed = send("PATCH", "/api/v1/me/onboarding/nickname", Map.of("nickname", korean), login.cookie(), header);
        assertThat(renamed.status()).as(String.valueOf(renamed.body())).isEqualTo(200);
        Res me = send("GET", "/api/v1/me", null, login.cookie());
        assertThat(me.status()).as(String.valueOf(me.body())).isEqualTo(200);
        assertThat(me.child("player").get("nickname")).isEqualTo(korean);
        Res dup = send("PATCH", "/api/v1/me/onboarding/nickname", Map.of("nickname", "가" + suffix.substring(0, 6)), login.cookie(), header);
        assertThat(dup.status()).isEqualTo(200); // 원래 이름으로 되돌리기는 허용
        Res other = send("POST", "/api/v1/auth/signup",
                Map.of("loginId", "kor2" + suffix, "password", "carcarcar1", "nickname", "나" + suffix.substring(0, 6)), null);
        assertThat(other.status()).isEqualTo(201);
        Res taken = send("PATCH", "/api/v1/me/onboarding/nickname", Map.of("nickname", "나" + suffix.substring(0, 6)), login.cookie(), header);
        assertThat(taken.status()).isEqualTo(409);
        assertThat(String.valueOf(taken.body())).contains("다른 이름을 입력해 주세요");
        Res again = send("POST", "/api/v1/auth/login", Map.of("loginId", loginId, "password", "carcarcar1"), null);
        assertThat(again.status()).as(String.valueOf(again.body())).isEqualTo(200);
        assertThat(send("GET", "/api/v1/me", null, again.cookie()).status()).isEqualTo(200);
    }

    @Test
    @DisplayName("GitLab OAuth 신규 계정은 일반 회원이며 닉네임 중복을 만들지 않는다")
    void gitLabCreatesRegularUniqueAccounts() {
        String suffix = uniqueSuffix().replace("-", "");
        var first = gitLabAccounts.signIn("sameuser" + suffix);
        var second = gitLabAccounts.signIn("sameuser" + suffix + "x");

        assertThat(jdbc.queryForObject("SELECT role FROM accounts WHERE id=?", String.class, first.accountId())).isEqualTo("USER");
        assertThat(first.nickname()).isNotEqualTo(second.nickname());
        assertThat(gitLabAccounts.signIn("sameuser" + suffix).playerId()).isEqualTo(first.playerId());
    }

    // --- 도우미 -------------------------------------------------------------

    private record Res(int status, Map<String, Object> body, String cookie, String setCookie) {

        @SuppressWarnings("unchecked")
        Map<String, Object> child(String key) {
            return (Map<String, Object>) body.get(key);
        }
    }

    private Res send(String method, String path, Object body, String cookie) {
        return send(method, path, body, cookie, Map.of());
    }

    private Res send(String method, String path, Object body, String cookie, Map<String, String> headers) {
        HttpRequest.BodyPublisher payload = body == null
                ? HttpRequest.BodyPublishers.noBody()
                : HttpRequest.BodyPublishers.ofString(JSON.writeValueAsString(body));
        HttpRequest.Builder request = HttpRequest.newBuilder()
                .uri(URI.create("http://localhost:" + port + path))
                .timeout(Duration.ofSeconds(20))
                .header("Content-Type", "application/json")
                .method(method, payload);
        if (cookie != null) {
            request.header("Cookie", cookie);
        }
        headers.forEach(request::header);
        try {
            HttpResponse<String> response = client.send(request.build(), HttpResponse.BodyHandlers.ofString());
            Map<String, Object> parsed = response.body() == null || response.body().isBlank()
                    ? Map.of()
                    : JSON.readValue(response.body(), MAP);
            String setCookie = response.headers().allValues("Set-Cookie").stream()
                    .filter(value -> value.startsWith("SEOULISLAND_SESSION=")).findFirst().orElse(null);
            return new Res(response.statusCode(), parsed, sessionCookie(response), setCookie);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException(e);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private String sessionCookie(HttpResponse<?> response) {
        return response.headers().allValues("Set-Cookie").stream()
                .filter(value -> value.startsWith("SEOULISLAND_SESSION="))
                .map(value -> {
                    int end = value.indexOf(';');
                    return end < 0 ? value : value.substring(0, end);
                })
                .findFirst()
                .orElse(null);
    }
}
