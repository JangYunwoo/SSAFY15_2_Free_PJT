package com.ssafy.seoulisland.identity.auth;

import java.security.SecureRandom;
import java.util.Locale;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;

@Service
public class PasswordResetService {

    private static final String PASSWORD_CHARACTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    private final SecureRandom random = new SecureRandom();
    private final JdbcClient db;
    private final PasswordEncoder passwordEncoder;

    public PasswordResetService(JdbcClient db, PasswordEncoder passwordEncoder) {
        this.db = db;
        this.passwordEncoder = passwordEncoder;
    }

    static String normalizeEmail(String raw) {
        return raw == null || raw.isBlank() ? null : raw.trim().toLowerCase(Locale.ROOT);
    }

    @Transactional
    public String reset(String nickname, String rawEmail) {
        UUID account = db.sql("""
                SELECT a.id FROM accounts a
                  JOIN players p ON p.account_id = a.id
                  JOIN auth_identities i ON i.account_id = a.id AND i.provider = 'LOCAL'
                 WHERE p.nickname = ? AND a.email = ? AND a.status = 'ACTIVE'
                 FOR UPDATE OF a, p, i
                """)
                .params(nickname, normalizeEmail(rawEmail))
                .query(UUID.class).optional()
                .orElseThrow(() -> ApiV1Exception.of(ErrorCode.INVALID_REQUEST,
                        "닉네임과 이메일이 일치하지 않아요."));
        // shortcut: 닉네임과 이메일만 확인한다. 이메일 소유 증명이 필요할 때 인증 단계를 추가한다.
        String temporaryPassword = generatePassword(random);
        db.sql("UPDATE auth_identities SET password_hash = ? WHERE account_id = ? AND provider = 'LOCAL'")
                .params(passwordEncoder.encode(temporaryPassword), account).update();
        db.sql("UPDATE accounts SET password_reset_hash = NULL, password_reset_expires_at = NULL, updated_at = now() WHERE id = ?")
                .param(account).update();
        db.sql("DELETE FROM spring_session WHERE principal_name IN (SELECT id::text FROM players WHERE account_id = ?)")
                .param(account).update();
        return temporaryPassword;
    }

    static String generatePassword(SecureRandom random) {
        int length = 12 + random.nextInt(9);
        StringBuilder password = new StringBuilder(length);
        for (int i = 0; i < length; i++) {
            password.append(PASSWORD_CHARACTERS.charAt(random.nextInt(PASSWORD_CHARACTERS.length())));
        }
        return password.toString();
    }
}
