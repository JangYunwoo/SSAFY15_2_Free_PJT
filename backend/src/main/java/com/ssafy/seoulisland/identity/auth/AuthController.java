package com.ssafy.seoulisland.identity.auth;

import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.context.SecurityContextHolderStrategy;
import org.springframework.security.web.authentication.logout.SecurityContextLogoutHandler;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.admin.AdminProgressFill;
import com.ssafy.seoulisland.identity.auth.AuthDtos.LoginRequest;
import com.ssafy.seoulisland.identity.auth.AuthDtos.PasswordResetRequest;
import com.ssafy.seoulisland.identity.auth.AuthDtos.PasswordResetResponse;
import com.ssafy.seoulisland.identity.auth.AuthDtos.PlayerEnvelope;
import com.ssafy.seoulisland.identity.auth.AuthDtos.PlayerSummary;
import com.ssafy.seoulisland.identity.auth.AuthDtos.SignupRequest;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import jakarta.validation.Valid;

/**
 * 회원가입 · 로그인 · 로그아웃 (docs/erd-api-design.md §8.1).
 *
 * <p>프론트(frontend/src/api/authApi.js)가 부르는 경로·본문과 맞춘다.
 * 로그인에 성공하면 여기서 직접 세션을 만들고 {@code SecurityContext} 를 세션에 저장한다
 * (필터가 만드는 로그인 폼을 쓰지 않는다).
 */
@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {

    private final AuthService authService;
    private final AdminProgressFill progressFill;
    private final PasswordResetService passwordReset;
    private final SessionAudit sessionAudit;
    private final SecurityContextHolderStrategy holderStrategy = SecurityContextHolder.getContextHolderStrategy();
    private final SecurityContextRepository securityContextRepository = new HttpSessionSecurityContextRepository();
    private final SecurityContextLogoutHandler logoutHandler = new SecurityContextLogoutHandler();

    public AuthController(AuthService authService, AdminProgressFill progressFill, PasswordResetService passwordReset,
            SessionAudit sessionAudit) {
        this.authService = authService;
        this.progressFill = progressFill;
        this.passwordReset = passwordReset;
        this.sessionAudit = sessionAudit;
    }

    /** 로그인 화면의 세션 확인. 미로그인은 오류가 아닌 정상 상태로 응답한다. */
    @GetMapping("/session")
    public ResponseEntity<java.util.Map<String, Boolean>> session(
            @RequestParam(defaultValue = "false") boolean expected, HttpServletRequest request) {
        Authentication authentication = holderStrategy.getContext().getAuthentication();
        boolean authenticated = authentication != null
                && !(authentication instanceof AnonymousAuthenticationToken)
                && authentication.getPrincipal() instanceof PlayerPrincipal;
        if (expected && !authenticated) {
            sessionAudit.expectedSessionMissing(request);
        }
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(java.util.Map.of("authenticated", authenticated));
    }

    @org.springframework.web.bind.annotation.GetMapping("/csrf")
    public java.util.Map<String,String> csrf(org.springframework.security.web.csrf.CsrfToken token) {
        return java.util.Map.of("headerName",token.getHeaderName(),"token",token.getToken());
    }

    /** {@code POST /api/v1/auth/signup} -> 201 {@code { "player": { "id", "nickname", "coinBalance" } }} */
    @PostMapping("/signup")
    @ResponseStatus(HttpStatus.CREATED)
    public PlayerEnvelope signup(@Valid @RequestBody SignupRequest request) {
        PlayerSummary player = authService.signup(request.loginId(), request.password(), request.nickname(), request.email());
        return new PlayerEnvelope(player);
    }

    /** {@code POST /api/v1/auth/password-reset} -> 200. 닉네임과 이메일을 확인해 비밀번호를 초기화한다. */
    @PostMapping("/password-reset")
    public ResponseEntity<PasswordResetResponse> requestPasswordReset(@Valid @RequestBody PasswordResetRequest request) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(new PasswordResetResponse(passwordReset.reset(request.nickname(), request.email())));
    }

    /**
     * {@code POST /api/v1/auth/login} -> 200 {@code { "player": { ... } }} + 세션 쿠키.
     *
     * <p>로그인 전에 쓰던 세션이 있으면 id 를 바꿔서 세션 고정 공격을 막는다.
     */
    @PostMapping("/login")
    public PlayerEnvelope login(@Valid @RequestBody LoginRequest request,
            HttpServletRequest servletRequest, HttpServletResponse servletResponse) {
        PlayerPrincipal principal = authService.login(request.loginId(), request.password());
        progressFill.afterLogin(principal.playerId()); // 관리자면 미션 · F1 · 경험치를 다 깬 상태로
        Authentication authentication = authService.authenticationFor(principal);

        if (servletRequest.getSession(false) != null) {
            servletRequest.changeSessionId();
        }
        SecurityContext context = holderStrategy.createEmptyContext();
        context.setAuthentication(authentication);
        holderStrategy.setContext(context);
        // 세션이 없으면 여기서 만들어지고, Spring Session JDBC 가 spring_session 에 저장한다.
        securityContextRepository.saveContext(context, servletRequest, servletResponse);
        sessionAudit.created(servletRequest.getSession(false), principal, SessionAudit.Reason.LOGIN);

        return PlayerEnvelope.of(authService.requirePlayer(principal.playerId()));
    }

    /** {@code POST /api/v1/auth/logout} -> 204. 세션을 만료하고 컨텍스트를 비운다. */
    @PostMapping("/logout")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void logout(HttpServletRequest servletRequest, HttpServletResponse servletResponse) {
        Authentication authentication = holderStrategy.getContext().getAuthentication();
        HttpSession session = servletRequest.getSession(false);
        UUID playerId = authentication != null && authentication.getPrincipal() instanceof PlayerPrincipal player
                ? player.playerId() : null;
        if (session == null) {
            logoutHandler.logout(servletRequest, servletResponse, authentication);
            return;
        }
        sessionAudit.terminate(session.getId(), playerId, SessionAudit.Reason.USER_LOGOUT,
                () -> logoutHandler.logout(servletRequest, servletResponse, authentication));
    }
}
