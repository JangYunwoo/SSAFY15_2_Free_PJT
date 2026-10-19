package com.ssafy.seoulisland.identity.auth;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.AuthDtos.MeResponse;

/**
 * 지금 로그인한 사용자 (docs/erd-api-design.md §8.1 {@code GET /api/v1/me}).
 *
 * <p>로그인하지 않았으면 {@link SecurityConfig} 의 entry point 가 401
 * {@code AUTH_REQUIRED} 를 v1 오류 형식으로 돌려준다. 프론트는 그 401 을 "로그인 안 함" 으로 읽는다
 * (frontend/src/components/TitleScreen.jsx:32).
 */
@RestController
@RequestMapping("/api/v1/me")
public class MeController {

    private final AuthService authService;

    public MeController(AuthService authService) {
        this.authService = authService;
    }

    /** {@code { "account": { "id", "role" }, "player": { "id", "nickname", "coinBalance" } }} */
    @GetMapping
    public MeResponse me(@CurrentPlayer PlayerPrincipal me) {
        return authService.me(me);
    }
}
