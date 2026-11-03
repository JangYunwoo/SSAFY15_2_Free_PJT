package com.ssafy.seoulisland.identity.auth;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Locale;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mail.MailException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;

/**
 * 비밀번호 찾기: 가입 이메일로 재설정 링크를 보내고, 그 링크의 토큰으로 새 비밀번호를 정한다.
 *
 * <p>토큰 원문은 메일에만 실린다. DB 에는 SHA-256 만 두고 30분 뒤 만료, 한 번 쓰면 지운다.
 * 가입한 이메일인지와 관계없이 같은 HTTP 응답을 반환한다. 메일은 커밋 뒤 따로 보낸다.
 */
@Service
public class PasswordResetService {

    private static final Logger log = LoggerFactory.getLogger(PasswordResetService.class);
    private static final Duration TTL = Duration.ofMinutes(30);
    /** 같은 계정에 이 시간 안에 다시 요청하면 메일을 또 보내지 않는다 (메일 폭탄 방지) */
    private static final Duration RESEND_COOLDOWN = Duration.ofMinutes(1);

    private final JdbcClient db;
    private final PasswordEncoder passwordEncoder;
    private final ApplicationEventPublisher events;
    private final ObjectProvider<JavaMailSender> mailSender;
    private final String linkBase;
    private final String from;
    private final boolean logLink;
    private final SecureRandom random = new SecureRandom();

    record ResetMail(String to, String loginId, String link) {}

    record ResetCompleted(UUID playerId) {}

    private record Target(UUID accountId, String loginId) {}

    public PasswordResetService(JdbcClient db, PasswordEncoder passwordEncoder, ApplicationEventPublisher events,
            ObjectProvider<JavaMailSender> mailSender,
            @Value("${app.password-reset.link-base:http://localhost:5173}") String linkBase,
            @Value("${app.password-reset.from:${spring.mail.username:no-reply@localhost}}") String from,
            @Value("${app.password-reset.log-link:false}") boolean logLink) {
        this.db = db;
        this.passwordEncoder = passwordEncoder;
        this.events = events;
        this.mailSender = mailSender;
        this.linkBase = linkBase.replaceAll("/+$", "");
        this.from = from;
        this.logLink = logLink;
    }

    /** 비어 있으면 null, 아니면 앞뒤 공백을 빼고 소문자로. 저장 · 조회가 같은 모양을 쓴다. */
    static String normalizeEmail(String raw) {
        return raw == null || raw.isBlank() ? null : raw.trim().toLowerCase(Locale.ROOT);
    }

    @Transactional
    public void request(String rawEmail) {
        Instant now = Instant.now();
        var target = db.sql("""
                SELECT a.id, i.provider_subject FROM accounts a
                  JOIN auth_identities i ON i.account_id = a.id AND i.provider = 'LOCAL'
                 WHERE a.email = ? AND a.status = 'ACTIVE'
                   AND (a.password_reset_expires_at IS NULL OR a.password_reset_expires_at < ?)
                 FOR UPDATE OF a
                """)
                .params(normalizeEmail(rawEmail), Timestamp.from(now.plus(TTL).minus(RESEND_COOLDOWN)))
                .query((rs, n) -> new Target(rs.getObject(1, UUID.class), rs.getString(2)))
                .optional();
        if (target.isEmpty()) {
            return;
        }
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        db.sql("UPDATE accounts SET password_reset_hash = ?, password_reset_expires_at = ?, updated_at = now() WHERE id = ?")
                .params(sha256(token), Timestamp.from(now.plus(TTL)), target.get().accountId()).update();
        events.publishEvent(new ResetMail(normalizeEmail(rawEmail), target.get().loginId(), linkBase + "/#resetToken=" + token));
    }

    /** 새 비밀번호로 바꾸고, 토큰을 지우고, 이 계정의 로그인 세션을 모두 끊는다. */
    @Transactional
    public void confirm(String token, String newPassword) {
        String next = AuthService.checkNewPassword(newPassword);
        UUID account = db.sql("""
                SELECT id FROM accounts
                 WHERE password_reset_hash = ? AND password_reset_expires_at > ? AND status = 'ACTIVE'
                 FOR UPDATE
                """)
                .params(sha256(token), Timestamp.from(Instant.now()))
                .query(UUID.class).optional()
                .orElseThrow(() -> ApiV1Exception.of(ErrorCode.INVALID_REQUEST,
                        "링크가 만료됐거나 이미 썼어요. 비밀번호 찾기를 다시 해 주세요."));
        db.sql("UPDATE auth_identities SET password_hash = ? WHERE account_id = ? AND provider = 'LOCAL'")
                .params(passwordEncoder.encode(next), account).update();
        db.sql("UPDATE accounts SET password_reset_hash = NULL, password_reset_expires_at = NULL, updated_at = now() WHERE id = ?")
                .param(account).update();
        db.sql("DELETE FROM spring_session WHERE principal_name IN (SELECT id::text FROM players WHERE account_id = ?)")
                .param(account).update();
        db.sql("SELECT id FROM players WHERE account_id = ?").param(account).query(UUID.class).list()
                .forEach(playerId -> events.publishEvent(new ResetCompleted(playerId)));
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    void send(ResetMail mail) {
        Thread.startVirtualThread(() -> deliver(mail));
    }

    private void deliver(ResetMail mail) {
        JavaMailSender sender = mailSender.getIfAvailable();
        if (sender == null) {
            if (logLink) {
                log.info("메일 서버가 없어 비밀번호 재설정 링크를 로그로 남겨요 (로컬 전용): {}", mail.link());
            } else {
                log.warn("spring.mail.host 설정이 없어 비밀번호 재설정 메일을 보내지 못했어요");
            }
            return;
        }
        SimpleMailMessage message = new SimpleMailMessage();
        message.setFrom(from);
        message.setTo(mail.to());
        message.setSubject("[동글스울] 비밀번호 재설정 안내");
        message.setText("""
                안녕하세요, 동글스울 주민 %s 님.

                아래 링크에서 새 비밀번호를 정해 주세요. 링크는 30분 동안 한 번만 쓸 수 있어요.
                %s

                비밀번호 찾기를 요청하지 않았다면 이 메일은 무시해도 괜찮아요.
                """.formatted(mail.loginId(), mail.link()));
        try {
            sender.send(message);
        } catch (MailException e) {
            log.warn("비밀번호 재설정 메일을 보내지 못했어요: {}", e.getMessage());
        }
    }

    private static String sha256(String token) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
