package com.ssafy.seoulisland.identity.auth;

import java.io.IOException;
import java.time.Duration;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.http.HttpMethod;
import org.springframework.security.authorization.AuthorizationDecision;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.core.Authentication;
import org.springframework.security.crypto.factory.PasswordEncoderFactories;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.AuthenticationEntryPoint;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.access.AccessDeniedHandler;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.session.web.http.DefaultCookieSerializer;
import org.springframework.session.web.http.HttpSessionIdResolver;

import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.global.error.ApiV1ErrorResponse;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.global.request.RequestId;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import tools.jackson.databind.ObjectMapper;

/**
 * 세션 기반 인증 설정 (docs/erd-api-design.md §9.1).
 *
 * <p>세션은 Spring Session JDBC 가 Flyway V1 의 {@code spring_session} ·
 * {@code spring_session_attributes} 에 저장한다. 서버를 여러 대로 늘려도 같은 세션을 본다.
 *
 * <p><b>문서와 다른 점 (docs/erd-api-design.md:650 "상태 변경 요청: CSRF 방어 적용")</b><br>
 * 기존 MVP2/3 경로는 CSRF 토큰 검사를 끈다. 이미 배포된 프론트 클라이언트
 * ({@code frontend/src/api/v1.js} 의 {@code call()})는 CSRF 토큰을 읽지도 보내지도 않고,
 * 그 파일은 이번 단계에서 고치지 않는 전제다. 대신 두 가지로 막는다.
 * <ul>
 *   <li>세션 쿠키 {@code SameSite=Lax} — 다른 사이트에서 보낸 {@code POST} 에는 쿠키가 붙지 않는다.</li>
 *   <li>CORS 허용 출처를 명시 목록으로만 둔다 ({@code app.cors.allowed-origins},
 *       {@link com.ssafy.seoulisland.global.config.WebConfig}). {@code allowCredentials(true)} 를
 *       쓰므로 {@code *} 는 쓸 수 없다.</li>
 * </ul>
 * 신규 거래소 쓰기 경로는 CSRF를 검증한다. 기존 경로는 프론트 토큰 전송과 함께 전환한다.
 */
@Configuration
@EnableWebSecurity
public class SecurityConfig {

    private final ObjectMapper objectMapper;
    /** 관리자 판별 한 곳. 보안 설정이 먼저 만들어져도 되게 요청 때 꺼낸다. */
    private final ObjectProvider<AdminGuard> admins;

    public SecurityConfig(ObjectMapper objectMapper, ObjectProvider<AdminGuard> admins) {
        this.objectMapper = objectMapper;
        this.admins = admins;
    }

    @Bean
    public SecurityFilterChain securityFilterChain(HttpSecurity http, org.springframework.jdbc.core.simple.JdbcClient db,
            SessionAudit sessionAudit) throws Exception {
        var paths=org.springframework.security.web.servlet.util.matcher.PathPatternRequestMatcher.withDefaults();
        var marketPaths=new org.springframework.security.web.util.matcher.OrRequestMatcher(
            paths.matcher("/api/v1/market/**"), paths.matcher("/api/v1/designs/**"), paths.matcher("/api/v1/casino/**"), paths.matcher("/api/v1/fishing/**"), paths.matcher("/api/v1/survival/**"), paths.matcher("/api/v1/soccer/**"), paths.matcher("/api/v1/duckboat/**"), paths.matcher("/api/v1/racing/**"), paths.matcher("/api/v1/games/**"),
            paths.matcher("/api/v1/me/account"), paths.matcher("/api/v1/me/onboarding/**"), paths.matcher("/api/v1/me/nickname"), paths.matcher("/api/v1/me/design-applications/**"),
            paths.matcher("/api/v1/me/design-targets/**"), paths.matcher("/api/v1/reports"),
            paths.matcher("/api/v1/admin/**"), paths.matcher("/api/v1/agent-conversations/**"),
            paths.matcher("/api/v1/property-visits"),
            paths.matcher("/api/v1/spaces/{spaceId}/invitations"), paths.matcher("/api/v1/me/properties/{propertyId}/build"),
            paths.matcher("/api/v1/home-sites/purchase"), paths.matcher("/api/v1/me/properties/{propertyId}/home-placement"), paths.matcher("/api/v1/me/spaces/{spaceId}/wallpaper"), paths.matcher("/api/v1/me/spaces/{spaceId}/floor"),
            paths.matcher("/api/v1/me/spaces/{spaceId}/door"), paths.matcher("/api/v1/me/spaces/{spaceId}/stairs"), paths.matcher("/api/v1/me/spaces/{spaceId}/window"),
            paths.matcher("/api/v1/home-sites/{propertyId}/guestbook"));
        http
                .addFilterAfter(new AccountStatusFilter(db,objectMapper,sessionAudit), org.springframework.security.web.access.intercept.AuthorizationFilter.class)
                .cors(Customizer.withDefaults())
                .csrf(csrf -> csrf.requireCsrfProtectionMatcher(new org.springframework.security.web.util.matcher.AndRequestMatcher(
                    org.springframework.security.web.csrf.CsrfFilter.DEFAULT_CSRF_MATCHER,marketPaths)))
                .formLogin(AbstractHttpConfigurer::disable)
                .httpBasic(AbstractHttpConfigurer::disable)
                // 로그아웃은 AuthController 의 POST /api/v1/auth/logout 이 맡는다.
                .logout(AbstractHttpConfigurer::disable)
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.IF_REQUIRED))
                .authorizeHttpRequests(auth -> auth
                        // 1. 로그인 전에 부를 수 있어야 하는 두 곳
                        .requestMatchers(HttpMethod.POST, "/api/v1/auth/signup", "/api/v1/auth/login",
                                "/api/v1/auth/password-reset").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/v1/auth/csrf", "/api/v1/auth/session").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/v1/auth/gitlab/**").permitAll()
                        // 협동 퀘스트 공사 현장 완공도: 손님도 섬 건물 모습을 같이 본다 (읽기 전용)
                        .requestMatchers(HttpMethod.GET, "/api/v1/coop/sites").permitAll()
                        // 배치형 단독주택: 손님도 섬에 선 집을 본다 (읽기 전용)
                        .requestMatchers(HttpMethod.GET, "/api/v1/home-sites").permitAll()
                        // 차종 · 등급 성능 상점 목록: 손님도 둘러본다 (보유 여부는 회원만, 구매는 아래 인증 구간)
                        .requestMatchers(HttpMethod.GET, "/api/v1/vehicle-models").permitAll()
                        // 점검 · 공지 배너 (로그인 화면에서도 보여야 함)
                        .requestMatchers(HttpMethod.GET, "/api/v1/status").permitAll()
                        // 발표 시연 스위치 (CompanionDemo): 로그인 전 첫 화면도 읽는다 (true/false 하나뿐)
                        .requestMatchers(HttpMethod.GET, "/api/v1/demo/features").permitAll()
                        // 게임 공지 기록 (로또 추첨 · 상점 새 물건): 손님도 폰에서 본다 (읽기 전용)
                        .requestMatchers(HttpMethod.GET, "/api/v1/notices").permitAll()
                        // 관리자 GitLab 로그인 (로그인 전에 부름)
                        .requestMatchers(HttpMethod.GET, "/api/v1/admin/auth/**").permitAll()
                        // 다른 주민이 소환 중인 그린 탈것 몸통: 손님도 섬에서 그 차 모습을 같이 본다 (읽기 전용)
                        .requestMatchers(HttpMethod.GET, "/api/v1/drawn-vehicles/*/shared").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/v1/appearance/design-versions/*/preview").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/v1/appearance/drawn-hair/*.png").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/v1/appearance/drawn-top/*.png").permitAll()
                        // 레이싱 리그 칭호(이름표 위) · 명예의 전당 동상: 손님도 섬에서 같이 본다 (읽기 전용)
                        .requestMatchers(HttpMethod.GET, "/api/v1/racing/public/**").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/v1/learning/public/**").permitAll()
                        // 미니게임 랭킹: 손님도 봄 (로그인했으면 내 순위도)
                        .requestMatchers(HttpMethod.GET, "/api/v1/games/*/rankings").permitAll()
                        // 주민(NPC) 하루 계획표 · 혼잣말 묶음: 손님도 같은 자리의 주민을 본다 (읽기 전용, 설계 npc-life-companion 5-4)
                        .requestMatchers(HttpMethod.GET, "/api/v1/npcs/plan", "/api/v1/npcs/lines", "/api/v1/npcs/voices").permitAll()
                        // 2. AI worker 전용 구간. 사용자 세션이 아니라 service identity 로 인증한다.
                        //    4단계에서 들어오는 worker 전용 필터가 이 경로의 인증을 직접 소유하므로
                        //    세션 기준으로는 열어 둔다 (docs/erd-api-design.md:653).
                        .requestMatchers("/internal/v1/**", "/api/internal/v1/**").permitAll()
                        // 3. 나머지 v1 은 전부 로그인 필요
                        .requestMatchers("/api/v1/**").authenticated()
                        // 4. 섬 인원 수 (읽기 전용) 와 멀티플레이 WebSocket 은 열어 둔다.
                        //    옛 손님 데모 API (/api/players · /api/shop · /api/rankings · /api/games) 는 지웠다. 그 주소는 7 의 기본 차단에 걸린다.
                        .requestMatchers(HttpMethod.GET, "/api/island").permitAll()
                        .requestMatchers("/ws/**").permitAll()
                        // 5. 운영 엔드포인트. health 만 열어 두고(컨테이너·로드밸런서가 찌른다)
                        //    메트릭 · info 처럼 내부 사정을 드러내는 것은 관리자만 본다.
                        //    단 서버 안 호출(프록시 헤더 없음 — EC2 스크립트 · 모니터링)은 그대로 허용 (IslandTuningGuard 와 같은 기준).
                        .requestMatchers("/actuator/health", "/actuator/health/**").permitAll()
                        .requestMatchers("/actuator/metrics", "/actuator/metrics/**", "/actuator/info")
                                .access((authentication, context) -> new AuthorizationDecision(
                                        inServer(context.getRequest()) || isAdmin(authentication.get())))
                        .requestMatchers("/actuator/**").authenticated()
                        // 6. 오류 응답 (컨트롤러 밖 예외 → /error 로 넘어감) 은 막으면 401 · 403 으로 바뀌어 원래 오류가 가려진다.
                        .dispatcherTypeMatchers(jakarta.servlet.DispatcherType.ERROR).permitAll()
                        .requestMatchers("/error").permitAll()
                        // 7. 위 목록에 없는 주소는 전부 막는다 (기본 차단). 새 주소는 여기 위에 허용 규칙을 같이 추가할 것.
                        .anyRequest().denyAll())
                .exceptionHandling(handling -> handling
                        .authenticationEntryPoint(authenticationEntryPoint())
                        .accessDeniedHandler(accessDeniedHandler()));
        return http.build();
    }

    /** nginx 를 거치지 않은 요청 (nginx 는 X-Forwarded-For · X-Real-IP 를 붙인다) */
    static boolean inServer(HttpServletRequest request) {
        return request.getHeader("X-Forwarded-For") == null && request.getHeader("X-Real-IP") == null;
    }

    private boolean isAdmin(Authentication authentication) {
        return authentication != null && authentication.getPrincipal() instanceof PlayerPrincipal me
                && admins.getObject().isActiveAdmin(me.accountId());
    }

    /** 로그인하지 않은 요청: 401 {@code AUTH_REQUIRED} 를 v1 오류 형식으로 (docs/erd-api-design.md §9.3). */
    private AuthenticationEntryPoint authenticationEntryPoint() {
        return (request, response, authException) -> writeError(response, ErrorCode.AUTH_REQUIRED);
    }

    /** 권한이 모자란 요청: 403 {@code NOT_OWNER}. */
    private AccessDeniedHandler accessDeniedHandler() {
        return (request, response, deniedException) -> writeError(response, ErrorCode.NOT_OWNER);
    }

    private void writeError(HttpServletResponse response, ErrorCode code) throws IOException {
        if (response.isCommitted()) {
            return;
        }
        response.setStatus(code.status().value());
        response.setContentType("application/json;charset=UTF-8");
        ApiV1ErrorResponse body = ApiV1ErrorResponse.of(code, null, RequestId.current(), null);
        response.getWriter().write(objectMapper.writeValueAsString(body));
    }

    /**
     * 세션 쿠키 모양. {@code HttpOnly} 라서 자바스크립트가 읽지 못하고,
     * {@code SameSite=Lax} 라서 다른 사이트의 상태 변경 요청에는 붙지 않는다.
     * {@code Secure} 는 local 프로필(http://localhost)에서만 끈다.
     * 수명은 서버 세션({@code spring.session.timeout})과 맞춘다. 수명이 없으면 브라우저를 닫을 때
     * 쿠키만 지워져서, 서버 세션은 살아 있는데 로그인이 풀린다.
     *
     * <p>게임과 관리자 콘솔은 쿠키 이름만 다르고 모양은 같다 ({@link ConsoleSessionIdResolver}).
     */
    @Bean
    public HttpSessionIdResolver httpSessionIdResolver(Environment environment) {
        return new ConsoleSessionIdResolver(cookieSerializer(environment, "SEOULISLAND_SESSION"),
                cookieSerializer(environment, "SEOULISLAND_ADMIN_SESSION"));
    }

    private static DefaultCookieSerializer cookieSerializer(Environment environment, String name) {
        boolean secure = !environment.acceptsProfiles(Profiles.of("local"));
        DefaultCookieSerializer serializer = new DefaultCookieSerializer();
        serializer.setCookieName(name);
        serializer.setCookiePath("/");
        serializer.setUseHttpOnlyCookie(true);
        serializer.setUseSecureCookie(secure);
        serializer.setSameSite("Lax");
        Duration timeout = environment.getProperty("spring.session.timeout", Duration.class, Duration.ofDays(7));
        serializer.setCookieMaxAge((int) timeout.toSeconds());
        return serializer;
    }

    /**
     * 비밀번호 해시. {@code {bcrypt}} 접두사가 붙어 저장되므로 나중에 알고리즘을 바꿔도
     * 예전 해시를 그대로 확인할 수 있다.
     */
    @Bean
    public PasswordEncoder passwordEncoder() {
        return PasswordEncoderFactories.createDelegatingPasswordEncoder();
    }

    /**
     * 로그인은 {@link AuthService} 가 {@code auth_identities} 를 직접 조회해 처리한다.
     *
     * <p>이 빈이 없으면 Spring Boot 가 임의 비밀번호를 가진 기본 사용자 {@code user} 를 만들어
     * 로그에 찍는다. 쓰지 않는 계정을 두지 않으려고 항상 거부하는 구현을 등록한다.
     */
    @Bean
    public UserDetailsService userDetailsService() {
        return username -> {
            throw new UsernameNotFoundException("세션 로그인만 사용합니다.");
        };
    }
}
