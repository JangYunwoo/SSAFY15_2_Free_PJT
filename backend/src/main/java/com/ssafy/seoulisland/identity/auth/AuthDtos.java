package com.ssafy.seoulisland.identity.auth;

import java.util.UUID;

import com.ssafy.seoulisland.identity.Account;
import com.ssafy.seoulisland.identity.AccountRole;
import com.ssafy.seoulisland.identity.GamePlayer;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * {@code /api/v1/auth} · {@code /api/v1/me} 요청·응답 모양.
 *
 * <p>필드 이름과 길이 제한은 프론트(frontend/src/api/authApi.js 의 {@code LIMITS},
 * {@code checkSignup})와 맞춘다.
 */
public final class AuthDtos {

    private AuthDtos() {
    }

    /**
     * {@code POST /api/v1/auth/signup} 요청.
     *
     * <p>아이디·비밀번호는 프론트의 제한과 맞춘다. 닉네임은 주민 만들기에서 받으며,
     * 구버전 클라이언트가 보낸 닉네임은 호환을 위해 계속 허용한다.
     * 정규식 {@code ^[a-zA-Z0-9_]+$} 를 그대로 쓴다. 프론트도 보내기 전에 검사하지만
     * 서버가 다시 검사한다.
     */
    public record SignupRequest(
            @NotBlank(message = "아이디를 입력해 주세요.")
            @Size(min = 4, max = 20, message = "아이디는 4~20자로 써 주세요.")
            @Pattern(regexp = "^[a-zA-Z0-9_]+$", message = "아이디는 영문·숫자·_ 만 쓸 수 있어요.")
            String loginId,

            @NotBlank(message = "비밀번호를 입력해 주세요.")
            @Size(min = 8, max = 64, message = "비밀번호는 8~64자로 써 주세요.")
            String password,

            @Size(max = 8, message = "닉네임은 8글자까지 쓸 수 있어요.")
            String nickname,

            // 가입 화면은 필수로 받는다. 서버는 비워 둔 호출(테스트 · 부하 도구)도 받되, 그 계정은 비밀번호 찾기를 못 쓴다
            @Email(message = "이메일 주소를 확인해 주세요.")
            @Size(max = 254, message = "이메일은 254자까지 쓸 수 있어요.")
            String email) {

        /** 검증 실패 로그·디버거에 비밀번호 원문이 찍히지 않게 가린다. */
        @Override
        public String toString() {
            return "SignupRequest[loginId=" + loginId + ", password=***, nickname=" + nickname + ", email=" + email + "]";
        }
    }

    /** {@code POST /api/v1/auth/password-reset} 요청. */
    public record PasswordResetRequest(
            @NotBlank(message = "이메일을 입력해 주세요.")
            @Email(message = "이메일 주소를 확인해 주세요.")
            @Size(max = 254, message = "이메일은 254자까지 쓸 수 있어요.")
            String email) {
    }

    /** {@code POST /api/v1/auth/password-reset/confirm} 요청. 메일 링크의 토큰과 새 비밀번호. */
    public record PasswordResetConfirm(
            @NotBlank(message = "링크가 올바르지 않아요.")
            @Size(max = 100, message = "링크가 올바르지 않아요.")
            String token,

            @NotBlank(message = "새 비밀번호를 입력해 주세요.")
            String password) {

        @Override
        public String toString() {
            return "PasswordResetConfirm[token=***, password=***]";
        }
    }

    /** {@code POST /api/v1/auth/login} 요청. */
    public record LoginRequest(
            @NotBlank(message = "아이디를 입력해 주세요.")
            @Size(max = 20, message = "아이디는 4~20자로 써 주세요.")
            String loginId,

            @NotBlank(message = "비밀번호를 입력해 주세요.")
            @Size(max = 64, message = "비밀번호는 8~64자로 써 주세요.")
            String password) {

        /** 검증 실패 로그·디버거에 비밀번호 원문이 찍히지 않게 가린다. */
        @Override
        public String toString() {
            return "LoginRequest[loginId=" + loginId + ", password=***]";
        }
    }

    /** 프론트가 읽는 {@code me.player} 모양: {@code { id, nickname, coinBalance, nicknamePending, playSeconds }}. playSeconds = 누적 플레이 시간(초) */
    public record PlayerSummary(UUID id, String nickname, long coinBalance, boolean nicknamePending, long playSeconds) {

        public static PlayerSummary of(GamePlayer player) {
            return new PlayerSummary(player.getId(), player.getNickname(), player.getCoinBalance(),
                    AuthService.isPendingNickname(player.getNickname()), player.getPlaySeconds());
        }
    }

    /** {@code { "account": { "id", "role" } }}. */
    public record AccountSummary(UUID id, AccountRole role) {

        public static AccountSummary of(Account account) {
            return new AccountSummary(account.getId(), account.getRole());
        }
    }

    /** 회원가입·로그인 응답 {@code { "player": { ... } }} (docs/erd-api-design.md §8.1). */
    public record PlayerEnvelope(PlayerSummary player) {

        public static PlayerEnvelope of(GamePlayer player) {
            return new PlayerEnvelope(PlayerSummary.of(player));
        }
    }

    /** {@code GET /api/v1/me} 응답 {@code { "account": { ... }, "player": { ... } }}. */
    public record MeResponse(AccountSummary account, PlayerSummary player) {
    }
}
