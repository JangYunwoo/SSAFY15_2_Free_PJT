package com.ssafy.seoulisland.identity.auth;

import org.springframework.http.HttpStatus;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.RequestParam;

import com.ssafy.seoulisland.identity.auth.AuthDtos.MeResponse;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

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
    private final HttpSessionSecurityContextRepository securityContexts = new HttpSessionSecurityContextRepository();

    public record RenameNicknameRequest(
            @NotBlank(message = "닉네임을 입력해 주세요.")
            @Size(max = 8, message = "닉네임은 8글자까지 쓸 수 있어요.")
            String nickname) {
    }

    public record ChangePasswordRequest(
            @NotBlank(message = "지금 비밀번호를 입력해 주세요.")
            @Size(max = 64, message = "비밀번호는 8~64자로 써 주세요.")
            String currentPassword,

            @NotBlank(message = "새 비밀번호를 입력해 주세요.")
            @Size(min = 8, max = 64, message = "새 비밀번호는 8~64자로 써 주세요.")
            String newPassword) {

        /** 검증 실패 로그·디버거에 비밀번호 원문이 찍히지 않게 가린다. */
        @Override
        public String toString() {
            return "ChangePasswordRequest[currentPassword=***, newPassword=***]";
        }
    }

    public MeController(AuthService authService) {
        this.authService = authService;
    }

    /** {@code { "account": { "id", "role" }, "player": { "id", "nickname", "coinBalance", "playSeconds" } }} */
    @GetMapping
    public MeResponse me(@CurrentPlayer PlayerPrincipal me) {
        return authService.me(me);
    }

    /** 커스터마이징에서 이름을 확정하기 전에 중복 여부를 확인한다. 최종 저장에서도 다시 검사한다. */
    @GetMapping("/onboarding/nickname-availability")
    public java.util.Map<String, Boolean> nicknameAvailability(@CurrentPlayer PlayerPrincipal me,
            @RequestParam String nickname) {
        return java.util.Map.of("available", authService.nicknameAvailable(me, nickname));
    }

    /** 주민 만들기에서 수정한 이름을 계정과 현재 세션에 함께 반영한다. */
    @PatchMapping("/onboarding/nickname")
    public MeResponse renameNickname(@CurrentPlayer PlayerPrincipal me,
            @Valid @RequestBody RenameNicknameRequest request,
            HttpServletRequest httpRequest, HttpServletResponse httpResponse) {
        PlayerPrincipal renamed = authService.rename(me, request.nickname());
        var context = SecurityContextHolder.createEmptyContext();
        context.setAuthentication(authService.authenticationFor(renamed));
        SecurityContextHolder.setContext(context);
        securityContexts.saveContext(context, httpRequest, httpResponse);
        return authService.me(renamed);
    }

    /** 마이페이지에서 10,000냥을 내고 닉네임을 변경한다. Idempotency-Key 필수 (같은 키 재전송 = 한 번만 차감). */
    @PatchMapping("/nickname")
    public MeResponse changeNickname(@CurrentPlayer PlayerPrincipal me,
            @RequestHeader("Idempotency-Key") String idempotencyKey,
            @Valid @RequestBody RenameNicknameRequest request,
            HttpServletRequest httpRequest, HttpServletResponse httpResponse) {
        PlayerPrincipal renamed = authService.paidRename(me, request.nickname(), idempotencyKey);
        var context = SecurityContextHolder.createEmptyContext();
        context.setAuthentication(authService.authenticationFor(renamed));
        SecurityContextHolder.setContext(context);
        securityContexts.saveContext(context, httpRequest, httpResponse);
        return authService.me(renamed);
    }

    /** 마이페이지 비밀번호 재설정 {currentPassword, newPassword} → 204 */
    @PatchMapping("/password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void changePassword(@CurrentPlayer PlayerPrincipal me, @Valid @RequestBody ChangePasswordRequest request) {
        authService.changePassword(me, request.currentPassword(), request.newPassword());
    }
}
