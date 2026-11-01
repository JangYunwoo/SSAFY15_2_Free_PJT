package com.ssafy.seoulisland.admin;

import static org.assertj.core.api.Assertions.assertThat;

import com.ssafy.seoulisland.admin.sanction.SanctionCache;
import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.AdminFixtures.Who;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.ApplicationContext;
import org.springframework.core.MethodParameter;
import org.springframework.http.MediaType;
import org.springframework.http.server.PathContainer;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ValueConstants;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.mvc.condition.NameValueExpression;
import org.springframework.web.servlet.mvc.method.RequestMappingInfo;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;
import org.springframework.web.util.pattern.PathPattern;
import org.springframework.web.util.pattern.PathPatternParser;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * 관리자 API 전부 자동 순회 (9번 2-a). 손 목록이 아니라 실제 매핑({@link RequestMappingHandlerMapping})을 돈다.
 * 새 관리자 API 를 만들면 저절로 들어온다. 예외는 {@link #EXEMPT} 3개뿐이고, 더하면 실패한다.
 *
 * <p>각 경로를 비로그인 · 일반 회원 · 정지 계정 · 게임 정지 관리자 · 권한 내려간 관리자 세션으로 부른다.
 * 쓰기는 CSRF 토큰을 붙인다 (CSRF 403 이 아니라 권한 403 을 보려고). 모든 경우 상태가 안 바뀐다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AdminEndpointCoverageTest {

    /** 관리자 경로지만 관리자 검사가 없는 것 (로그인 전 GitLab 로그인). 이 밖은 없다. */
    static final Set<String> EXEMPT = Set.of(
            "GET /api/v1/admin/auth/config",
            "GET /api/v1/admin/auth/gitlab/start",
            "GET /api/v1/admin/auth/gitlab/callback");

    static final String ZERO = "00000000-0000-0000-0000-000000000000";
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final TypeReference<Map<String, Object>> MAP = new TypeReference<>() {
    };

    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    ApplicationContext context;

    @Autowired
    SanctionCache sanctions;

    private final HttpClient http = HttpClient.newBuilder().followRedirects(HttpClient.Redirect.NEVER)
            .connectTimeout(Duration.ofSeconds(10)).build();

    /** 부를 요청 하나: 메서드 · 채운 주소 · 보낼 Content-Type */
    record Route(String method, String pattern, String url, String contentType) {
        String key() {
            return method + " " + pattern;
        }

        boolean write() {
            return !method.equals("GET") && !method.equals("HEAD");
        }
    }

    record Res(int status, String code, String raw) {
    }

    /** 세션 쿠키 + 그 세션의 CSRF 헤더 */
    record Session(String cookie, String csrfHeader, String csrfToken) {
    }

    // --- 테스트 ---------------------------------------------------------------

    @Test
    @DisplayName("예외 목록은 정확히 GitLab 로그인 3개 · 관리자 경로 100개 이상")
    void 매핑_수집() {
        Map<String, Route> all = routes();
        Set<String> exempt = new TreeSet<>();
        all.keySet().stream().filter(k -> k.split(" ", 2)[1].startsWith("/api/v1/admin/auth/")).forEach(exempt::add);
        assertThat(exempt).as("/api/v1/admin/auth/** 아래 새 API 는 안전망 밖이다. 로그인 전 API 가 아니면 다른 경로로").containsExactlyInAnyOrderElementsOf(EXEMPT);
        assertThat(all.size() - exempt.size()).as("수집된 관리자 API 수 (매핑 수집이 깨져 0개로 통과하는 것 막기)").isGreaterThanOrEqualTo(100);
    }

    @Test
    @DisplayName("모든 관리자 API: 비로그인 401 · 회원 403 · 정지 401/403 · 게임 정지 관리자 403 ACCOUNT_BANNED · 권한 내려간 세션 403 · 상태 그대로")
    void 모든_관리자_API_막힘() {
        List<Route> routes = guarded();
        AdminFixtures fx = new AdminFixtures(new ApiClient(port), jdbc);

        Session member = session(fx.member().cookie());
        Who suspendedWho = fx.admin();
        Session suspended = session(suspendedWho.cookie());
        Who demotedWho = fx.admin();
        Session demoted = session(demotedWho.cookie());
        Who bannedWho = fx.admin();
        // 게임 정지는 요청 한 번에 세션을 끝내므로 경로마다 세션 하나 (정지 전에 로그인 · CSRF 를 받아 둔다)
        List<Session> banned = new ArrayList<>();
        for (int i = 0; i < routes.size(); i++) {
            banned.add(session(i == 0 ? bannedWho.cookie() : login(bannedWho.loginId())));
        }

        jdbc.update("UPDATE accounts SET status = 'SUSPENDED' WHERE id = ?", suspendedWho.accountId());
        jdbc.update("UPDATE accounts SET role = 'USER' WHERE id = ?", demotedWho.accountId());
        jdbc.update("INSERT INTO sanctions (player_id, type, reason, issued_by) VALUES (?, 'GAME_BAN', '권한 순회 테스트', ?)",
                bannedWho.playerId(), bannedWho.playerId());
        sanctions.recompute(bannedWho.playerId());

        long[] before = state();
        List<String> failures = new ArrayList<>();
        for (int i = 0; i < routes.size(); i++) {
            Route r = routes.get(i);
            Session anonymous = r.write() ? session(null) : null;
            expect(failures, r, "비로그인", call(r, anonymous), Set.of(401), "AUTH_REQUIRED");
            expect(failures, r, "일반 회원", call(r, member), Set.of(403), "NOT_OWNER");
            expect(failures, r, "정지 계정", call(r, suspended), Set.of(401, 403), null);
            expect(failures, r, "게임 정지 관리자", call(r, banned.get(i)), Set.of(403), "ACCOUNT_BANNED");
            expect(failures, r, "권한 내려간 관리자", call(r, demoted), Set.of(403), "NOT_OWNER");
        }
        assertThat(failures).as("막히지 않은 관리자 API").isEmpty();
        assertThat(state()).as("admin_actions · coin_transactions · sanctions 행 수").containsExactly(before);
        assertThat(jdbc.queryForObject("SELECT role FROM accounts WHERE id = ?", String.class, demotedWho.accountId()))
                .isEqualTo("USER");
    }

    @Test
    @DisplayName("F7 역할 올리기 API 는 없다: PATCH /admin/players/{id} role=ADMIN → 404/405, DB 역할 그대로")
    void 역할_올리기_API_없음() {
        AdminFixtures fx = new AdminFixtures(new ApiClient(port), jdbc);
        Who admin = fx.admin();
        Who member = fx.member();
        Session s = session(admin.cookie());
        for (String path : List.of("/api/v1/admin/players/" + member.playerId(), "/api/v1/admin/players/" + member.playerId() + "/role")) {
            for (String method : List.of("PATCH", "PUT", "POST")) {
                Res res = send(method, path, "application/json", "{\"role\":\"ADMIN\"}", s);
                assertThat(res.status()).as("%s %s", method, path).isIn(404, 405);
            }
        }
        Session self = session(member.cookie());
        assertThat(send("PATCH", "/api/v1/admin/players/" + member.playerId(), "application/json", "{\"role\":\"ADMIN\"}", self).status())
                .isIn(403, 404, 405);
        assertThat(jdbc.queryForObject("SELECT role FROM accounts WHERE id = ?", String.class, member.accountId())).isEqualTo("USER");
    }

    @Test
    @DisplayName("F14 게임 정지 · 권한 내려간 관리자는 진행 중 캠페인 이어 하기가 403, 지급 0")
    void 캠페인_이어하기_막힘() {
        AdminFixtures fx = new AdminFixtures(new ApiClient(port), jdbc);
        Who owner = fx.admin();
        Who receiver = fx.member();
        UUID campaign = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO reward_campaigns (id, title, amount, target, reason, status, created_by, recipients)
                VALUES (?, '권한 테스트', 100, 'ALL_MEMBERS', '권한 테스트', 'RUNNING', ?, 1)
                """, campaign, owner.playerId());
        jdbc.update("INSERT INTO campaign_recipients (campaign_id, player_id) VALUES (?, ?)", campaign, receiver.playerId());
        try {
            Who demotedWho = fx.admin();
            Session demoted = session(demotedWho.cookie());
            Who bannedWho = fx.admin();
            Session banned = session(bannedWho.cookie());
            jdbc.update("UPDATE accounts SET role = 'USER' WHERE id = ?", demotedWho.accountId());
            jdbc.update("INSERT INTO sanctions (player_id, type, reason, issued_by) VALUES (?, 'GAME_BAN', '권한 테스트', ?)",
                    bannedWho.playerId(), bannedWho.playerId());
            sanctions.recompute(bannedWho.playerId());
            long coins = coins(receiver.playerId());

            String path = "/api/v1/admin/reward-campaigns/" + campaign + "/run";
            Res a = send("POST", path, "application/json", "{}", demoted);
            assertThat(a.status()).isEqualTo(403);
            assertThat(a.code()).isEqualTo("NOT_OWNER");
            Res b = send("POST", path, "application/json", "{}", banned);
            assertThat(b.status()).isEqualTo(403);
            assertThat(b.code()).isEqualTo("ACCOUNT_BANNED");

            assertThat(coins(receiver.playerId())).isEqualTo(coins);
            assertThat(jdbc.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id = ?", Long.class, receiver.playerId()))
                    .isZero();
            assertThat(jdbc.queryForObject("SELECT status FROM campaign_recipients WHERE campaign_id = ?", String.class, campaign))
                    .isEqualTo("PENDING");
        } finally {
            jdbc.update("UPDATE reward_campaigns SET status = 'CANCELLED', finished_at = now() WHERE id = ?", campaign);
        }
    }

    @Test
    @DisplayName("actuator metrics · info: 밖(프록시 헤더)에서는 관리자만, 서버 안(헤더 없음)은 그대로")
    void actuator_관리자만() {
        AdminFixtures fx = new AdminFixtures(new ApiClient(port), jdbc);
        Session member = session(fx.member().cookie());
        Session admin = session(fx.admin().cookie());
        for (String path : List.of("/actuator/metrics", "/actuator/metrics/jvm.memory.used", "/actuator/info")) {
            assertThat(actuator(path, null, true).status()).as("비로그인 밖 %s", path).isEqualTo(401);
            assertThat(actuator(path, member, true).status()).as("회원 밖 %s", path).isEqualTo(403);
            assertThat(actuator(path, admin, true).status()).as("관리자 밖 %s", path).isEqualTo(200);
            assertThat(actuator(path, null, false).status()).as("서버 안 %s", path).isEqualTo(200);
        }
        // X-Real-IP 만 붙어도 밖이다
        HttpRequest.Builder b = HttpRequest.newBuilder(URI.create(base() + "/actuator/metrics")).GET().header("X-Real-IP", "203.0.113.9")
                .header("Cookie", member.cookie());
        assertThat(exchange(b).status()).isEqualTo(403);
        assertThat(actuator("/actuator/health", null, true).status()).isEqualTo(200);
    }

    // --- 매핑 수집 ------------------------------------------------------------

    /** /api/v1/admin 으로 시작하는 모든 (메서드, 경로). 키 = "METHOD /pattern" */
    Map<String, Route> routes() {
        Map<String, Route> out = new java.util.TreeMap<>();
        for (RequestMappingHandlerMapping mapping : context.getBeansOfType(RequestMappingHandlerMapping.class).values()) {
            for (Map.Entry<RequestMappingInfo, HandlerMethod> e : mapping.getHandlerMethods().entrySet()) {
                RequestMappingInfo info = e.getKey();
                for (String pattern : info.getPatternValues()) {
                    if (!pattern.equals("/api/v1/admin") && !pattern.startsWith("/api/v1/admin/")) {
                        continue;
                    }
                    Set<RequestMethod> methods = info.getMethodsCondition().getMethods();
                    List<String> names = methods.isEmpty() ? List.of("GET", "POST") : methods.stream().map(Enum::name).toList();
                    for (String method : names) {
                        Route r = new Route(method, pattern, url(pattern, info, e.getValue()), contentType(info));
                        out.put(r.key(), r);
                    }
                }
            }
        }
        return out;
    }

    List<Route> guarded() {
        return routes().values().stream().filter(r -> !EXEMPT.contains(r.key())).toList();
    }

    private static final Pattern VAR = Pattern.compile("\\{\\*?([A-Za-z0-9_]+)(?::[^}]*)?}");

    /** 경로 변수는 0 UUID · x 중 패턴에 맞는 것, 필수 query 는 타입에 맞는 더미 값 */
    static String url(String pattern, RequestMappingInfo info, HandlerMethod handler) {
        Map<String, Class<?>> types = new HashMap<>();
        StringBuilder query = new StringBuilder();
        for (MethodParameter p : handler.getMethodParameters()) {
            PathVariable pv = p.getParameterAnnotation(PathVariable.class);
            if (pv != null) {
                String name = !pv.name().isEmpty() ? pv.name() : !pv.value().isEmpty() ? pv.value() : p.getParameterName();
                types.put(name, p.getParameterType());
            }
            RequestParam rp = p.getParameterAnnotation(RequestParam.class);
            if (rp != null && rp.required() && ValueConstants.DEFAULT_NONE.equals(rp.defaultValue())
                    && !org.springframework.web.multipart.MultipartFile.class.isAssignableFrom(p.getParameterType())) {
                String name = !rp.name().isEmpty() ? rp.name() : !rp.value().isEmpty() ? rp.value() : p.getParameterName();
                if (name != null && !Map.class.isAssignableFrom(p.getParameterType())) {
                    query.append(query.isEmpty() ? "?" : "&").append(name).append('=').append(dummy(p.getParameterType()));
                }
            }
        }
        for (NameValueExpression<String> ex : info.getParamsCondition().getExpressions()) {
            if (!ex.isNegated()) {
                query.append(query.isEmpty() ? "?" : "&").append(ex.getName()).append('=')
                        .append(ex.getValue() == null ? "x" : ex.getValue());
            }
        }
        Matcher m = VAR.matcher(pattern);
        StringBuilder path = new StringBuilder();
        while (m.find()) {
            Class<?> type = types.getOrDefault(m.group(1), String.class);
            String value = UUID.class.equals(type) ? ZERO : Number.class.isAssignableFrom(box(type)) ? "1" : "x";
            m.appendReplacement(path, Matcher.quoteReplacement(value));
        }
        m.appendTail(path);
        String filled = path.toString();
        PathPattern parsed = PathPatternParser.defaultInstance.parse(pattern);
        if (!parsed.matches(PathContainer.parsePath(filled))) {
            // 정규식이 있는 변수: 후보를 차례로 넣어 본다
            for (String candidate : List.of(ZERO, "x", "X", "1", "a1")) {
                String alt = VAR.matcher(pattern).replaceAll(Matcher.quoteReplacement(candidate));
                if (parsed.matches(PathContainer.parsePath(alt))) {
                    filled = alt;
                    break;
                }
            }
        }
        return filled + query;
    }

    private static Class<?> box(Class<?> t) {
        if (!t.isPrimitive()) return t;
        if (t == int.class) return Integer.class;
        if (t == long.class) return Long.class;
        if (t == short.class) return Short.class;
        if (t == double.class) return Double.class;
        return t;
    }

    private static String dummy(Class<?> type) {
        Class<?> t = box(type);
        if (UUID.class.equals(t)) return ZERO;
        if (Number.class.isAssignableFrom(t)) return "1";
        if (Boolean.class.equals(t) || boolean.class.equals(type)) return "true";
        if (java.time.LocalDate.class.equals(t)) return "2026-01-01";
        if (java.time.temporal.Temporal.class.isAssignableFrom(t)) return "2026-01-01T00:00:00Z";
        if (t.isEnum()) return String.valueOf(t.getEnumConstants()[0]);
        return "x";
    }

    private static String contentType(RequestMappingInfo info) {
        Set<MediaType> consumes = info.getConsumesCondition().getConsumableMediaTypes();
        if (consumes.isEmpty() || consumes.stream().anyMatch(t -> t.includes(MediaType.APPLICATION_JSON))) {
            return "application/json";
        }
        MediaType first = consumes.iterator().next();
        return first.isCompatibleWith(MediaType.MULTIPART_FORM_DATA) ? "multipart/form-data; boundary=x" : first.toString();
    }

    // --- HTTP ---------------------------------------------------------------

    private String base() {
        return "http://localhost:" + port;
    }

    private String login(String loginId) {
        ApiClient.Res res = new ApiClient(port).send("POST", "/api/v1/auth/login",
                Map.of("loginId", loginId, "password", "testpassword1"), null);
        assertThat(res.cookie()).as("로그인 %s", res.body()).isNotNull();
        return res.cookie();
    }

    /** 쿠키(null 이면 새 손님 세션)와 그 세션의 CSRF 토큰 */
    private Session session(String cookie) {
        HttpRequest.Builder b = HttpRequest.newBuilder(URI.create(base() + "/api/v1/auth/csrf")).GET();
        if (cookie != null) {
            b.header("Cookie", cookie);
        }
        try {
            HttpResponse<String> res = http.send(b.build(), HttpResponse.BodyHandlers.ofString());
            Map<String, Object> body = JSON.readValue(res.body(), MAP);
            String c = cookie != null ? cookie : res.headers().allValues("Set-Cookie").stream()
                    .filter(v -> v.startsWith("SEOULISLAND_SESSION=")).map(v -> v.split(";", 2)[0]).findFirst().orElse(null);
            return new Session(c, String.valueOf(body.get("headerName")), String.valueOf(body.get("token")));
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private Res call(Route r, Session s) {
        return send(r.method(), r.url(), r.contentType(), r.write() ? (r.contentType().startsWith("multipart") ? "--x--\r\n" : "{}") : null, s);
    }

    private Res send(String method, String url, String contentType, String body, Session s) {
        HttpRequest.Builder b = HttpRequest.newBuilder(URI.create(base() + url)).timeout(Duration.ofSeconds(30))
                .method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(body));
        if (body != null) {
            b.header("Content-Type", contentType);
        }
        if (s != null) {
            if (s.cookie() != null) {
                b.header("Cookie", s.cookie());
            }
            b.header(s.csrfHeader(), s.csrfToken());
        }
        return exchange(b);
    }

    private Res actuator(String path, Session s, boolean proxied) {
        HttpRequest.Builder b = HttpRequest.newBuilder(URI.create(base() + path)).GET();
        if (proxied) {
            b.header("X-Forwarded-For", "203.0.113.9");
        }
        if (s != null) {
            b.header("Cookie", s.cookie());
        }
        return exchange(b);
    }

    private Res exchange(HttpRequest.Builder b) {
        try {
            HttpResponse<String> res = http.send(b.build(), HttpResponse.BodyHandlers.ofString());
            String code = null;
            try {
                Object c = JSON.readValue(res.body(), MAP).get("code");
                code = c == null ? null : String.valueOf(c);
            } catch (RuntimeException notJson) {
                // 본문이 JSON 이 아니면 code 없음
            }
            return new Res(res.statusCode(), code, res.body());
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private static void expect(List<String> failures, Route r, String who, Res res, Set<Integer> statuses, String code) {
        if (!statuses.contains(res.status()) || (code != null && !code.equals(res.code()))) {
            failures.add("%s [%s] → %d %s (기대 %s %s)".formatted(r.key(), who, res.status(), res.code(), statuses, code == null ? "" : code));
        }
    }

    private long[] state() {
        return new long[] {
                jdbc.queryForObject("SELECT count(*) FROM admin_actions", Long.class),
                jdbc.queryForObject("SELECT count(*) FROM coin_transactions", Long.class),
                jdbc.queryForObject("SELECT count(*) FROM sanctions", Long.class)};
    }

    private long coins(UUID player) {
        return jdbc.queryForObject("SELECT coin_balance FROM players WHERE id = ?", Long.class, player);
    }
}
