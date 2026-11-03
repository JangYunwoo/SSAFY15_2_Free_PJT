package com.ssafy.seoulisland.identity.auth;

import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.context.SecurityContextHolderStrategy;
import org.springframework.security.web.authentication.logout.SecurityContextLogoutHandler;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.admin.AdminProgressFill;
import com.ssafy.seoulisland.identity.auth.AuthDtos.LoginRequest;
import com.ssafy.seoulisland.identity.auth.AuthDtos.PasswordResetConfirm;
import com.ssafy.seoulisland.identity.auth.AuthDtos.PasswordResetRequest;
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
    private final LoginSessionTransactions loginSessions;
    private final SecurityContextHolderStrategy holderStrategy = SecurityContextHolder.getContextHolderStrategy();
    private final SecurityContextRepository securityContextRepository = new HttpSessionSecurityContextRepository();
    private final SecurityContextLogoutHandler logoutHandler = new SecurityContextLogoutHandler();

    public AuthController(AuthService authService, AdminProgressFill progressFill, PasswordResetService passwordReset,
            LoginSessionTransactions loginSessions) {
        this.authService = authService;
        this.progressFill = progressFill;
        this.passwordReset = passwordReset;
        this.loginSessions = loginSessions;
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

    /** {@code POST /api/v1/auth/password-reset} -> 202. 가입한 이메일인지는 응답으로 알려 주지 않는다. */
    @PostMapping("/password-reset")
    @ResponseStatus(HttpStatus.ACCEPTED)
    public void requestPasswordReset(@Valid @RequestBody PasswordResetRequest request) {
        passwordReset.request(request.email());
    }

    /** {@code POST /api/v1/auth/password-reset/confirm} -> 204. 메일 링크의 토큰으로 비밀번호를 바꾼다. */
    @PostMapping("/password-reset/confirm")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void confirmPasswordReset(@Valid @RequestBody PasswordResetConfirm request) {
        passwordReset.confirm(request.token(), request.password());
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
        loginSessions.afterCommit(() -> progressFill.afterLogin(principal.playerId()));
        Authentication authentication = authService.authenticationFor(principal);

        if (servletRequest.getSession(false) != null) {
            servletRequest.changeSessionId();
        }
        SecurityContext context = holderStrategy.createEmptyContext();
        context.setAuthentication(authentication);
        holderStrategy.setContext(context);
        // 세션이 없으면 여기서 만들어지고, Spring Session JDBC 가 spring_session 에 저장한다.
        securityContextRepository.saveContext(context, servletRequest, servletResponse);

        return PlayerEnvelope.of(authService.requirePlayer(principal.playerId()));
    }

    /** {@code POST /api/v1/auth/logout} -> 204. 세션을 만료하고 컨텍스트를 비운다. */
    @PostMapping("/logout")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void logout(HttpServletRequest servletRequest, HttpServletResponse servletResponse) {
        Authentication authentication = holderStrategy.getContext().getAuthentication();
        logoutHandler.logout(servletRequest, servletResponse, authentication);
        HttpSession session = servletRequest.getSession(false);
        if (session != null) {
            session.invalidate();
        }
    }
}
