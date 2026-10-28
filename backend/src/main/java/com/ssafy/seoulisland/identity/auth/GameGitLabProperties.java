package com.ssafy.seoulisland.identity.auth;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "app.auth.gitlab")
public record GameGitLabProperties(String baseUrl, String clientId, String clientSecret, String redirectUri) {
    public GameGitLabProperties {
        baseUrl = blank(baseUrl) ? "https://lab.ssafy.com" : baseUrl.strip().replaceAll("/+$", "");
        clientId = blank(clientId) ? null : clientId.strip();
        clientSecret = blank(clientSecret) ? null : clientSecret.strip();
        redirectUri = blank(redirectUri) ? null : redirectUri.strip();
    }

    public boolean enabled() {
        return clientId != null && clientSecret != null && redirectUri != null;
    }

    private static boolean blank(String value) {
        return value == null || value.isBlank();
    }

    @Override
    public String toString() {
        return "GameGitLabProperties[baseUrl=" + baseUrl + ", enabled=" + enabled() + "]";
    }
}
