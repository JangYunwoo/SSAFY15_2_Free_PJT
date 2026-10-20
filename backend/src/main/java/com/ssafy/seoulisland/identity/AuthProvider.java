package com.ssafy.seoulisland.identity;

/** 인증 수단. V1 {@code ck_auth_identity_provider} 와 값이 같아야 한다. */
public enum AuthProvider {
    /** 자체 ID · 비밀번호 */
    LOCAL,
    /** GitLab OAuth */
    GITLAB
}
