package com.ssafy.seoulisland.admin;

import java.util.List;
import java.util.Locale;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 관리자 GitLab 로그인 (app.admin.gitlab.*). client-id · client-secret 이 둘 다 있을 때만 켜진다.
 * 켜지면 관리자 화면은 GitLab 로그인 + 허용 목록(allowed-users)에 있는 사람만 쓸 수 있다.
 * 꺼져 있으면(로컬 · 테스트) 예전처럼 accounts.role = ADMIN 이면 관리자다.
 *
 * @param baseUrl      GitLab 주소 (기본 https://lab.ssafy.com)
 * @param clientId     GitLab OAuth 애플리케이션 ID
 * @param clientSecret GitLab OAuth 애플리케이션 Secret (서버 환경변수로만)
 * @param redirectUri  GitLab 앱에 등록한 Redirect URI. nginx 가 /api/ 만 백엔드로 넘기므로 /api/ 아래여야 한다
 * @param allowedUsers 관리자로 들일 GitLab 아이디 (쉼표로 구분, 대소문자 무시)
 */
@ConfigurationProperties(prefix = "app.admin.gitlab")
public record GitLabProperties(String baseUrl, String clientId, String clientSecret, String redirectUri,
                               List<String> allowedUsers) {

    public GitLabProperties {
        baseUrl = blank(baseUrl) ? "https://lab.ssafy.com" : baseUrl.strip().replaceAll("/+$", "");
        clientId = blank(clientId) ? null : clientId.strip();
        clientSecret = blank(clientSecret) ? null : clientSecret.strip();
        redirectUri = blank(redirectUri) ? null : redirectUri.strip();
        allowedUsers = allowedUsers == null ? List.of()
                : allowedUsers.stream().filter(u -> !blank(u)).map(u -> u.strip().replaceFirst("^@", "").toLowerCase(Locale.ROOT))
                        .filter(u -> u.matches("[a-z0-9._-]{1,255}")).toList();
    }

    public boolean enabled() {
        return clientId != null && clientSecret != null && redirectUri != null;
    }

    public boolean allows(String username) {
        return username != null && allowedUsers.contains(username.toLowerCase(Locale.ROOT));
    }

    private static boolean blank(String s) {
        return s == null || s.isBlank();
    }

    @Override
    public String toString() {
        // Secret 은 로그에 남기지 않는다
        return "GitLabProperties[baseUrl=" + baseUrl + ", enabled=" + enabled() + ", allowedUsers=" + allowedUsers + "]";
    }
}
