package com.ssafy.seoulisland.identity.auth;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.event.EventListener;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.session.Session;
import org.springframework.session.events.SessionExpiredEvent;
import org.springframework.stereotype.Component;

/** Security-safe session lifecycle logging. Never writes a raw session id or cookie. */
@Component
public class SessionAudit {

    private static final Logger log = LoggerFactory.getLogger(SessionAudit.class);
    private static final String GAME_COOKIE = "SEOULISLAND_SESSION";

    public enum Reason {
        LOGIN,
        GITLAB_LOGIN,
        USER_LOGOUT,
        INACTIVITY_TIMEOUT,
        ACCOUNT_WITHDRAWAL,
        ACCOUNT_DELETED,
        GAME_BAN,
        ADMIN_NICKNAME_CHANGE,
        ADMIN_NICKNAME_RESET,
        ADMIN_PASSWORD_RESET
    }

    enum MissingReason {
        COOKIE_MISSING,
        SESSION_NOT_FOUND,
        AUTHENTICATION_MISSING
    }

    public void created(HttpSession session, PlayerPrincipal player, Reason reason) {
        if (session == null || player == null) {
            log.warn("event=session_lifecycle action=CREATE_FAILED reason={} error=SESSION_OR_PLAYER_MISSING", reason);
            return;
        }
        log.info("event=session_lifecycle action=CREATED reason={} sidFp={} player={} expiresAt={}",
                reason, fingerprint(session.getId()), player.playerId(),
                Instant.ofEpochMilli(session.getLastAccessedTime()).plusSeconds(session.getMaxInactiveInterval()));
    }

    /** Executes an invalidation and records its exact server-side cause only after success. */
    public void terminate(HttpSession session, UUID playerId, Reason reason) {
        if (session == null) {
            return;
        }
        String id = session.getId();
        try {
            session.invalidate();
            terminated(id, playerId, reason);
        } catch (RuntimeException e) {
            failed(id, playerId, reason, e);
            throw e;
        }
    }

    /** Executes repository deletion and records its exact server-side cause only after success. */
    public void terminate(String sessionId, UUID playerId, Reason reason, Runnable deletion) {
        try {
            deletion.run();
            terminated(sessionId, playerId, reason);
        } catch (RuntimeException e) {
            failed(sessionId, playerId, reason, e);
            throw e;
        }
    }

    public void expectedSessionMissing(HttpServletRequest request) {
        String cookie = gameCookie(request);
        MissingReason reason = missingReason(request, cookie);
        log.info("event=session_auth_missing reason={} sidFp={}", reason,
                cookie == null ? "-" : fingerprint(decodedCookie(cookie)));
    }

    @EventListener
    public void expired(SessionExpiredEvent event) {
        Session session = event.getSession();
        UUID playerId = playerId(session);
        log.info("event=session_lifecycle action=TERMINATED reason={} sidFp={} player={} lastAccessedAt={} expiresAt={}",
                Reason.INACTIVITY_TIMEOUT, fingerprint(event.getSessionId()), value(playerId),
                session.getLastAccessedTime(), session.getLastAccessedTime().plus(session.getMaxInactiveInterval()));
    }

    static MissingReason missingReason(HttpServletRequest request, String cookie) {
        if (cookie == null) {
            return MissingReason.COOKIE_MISSING;
        }
        return request.getSession(false) == null ? MissingReason.SESSION_NOT_FOUND : MissingReason.AUTHENTICATION_MISSING;
    }

    static String fingerprint(String sessionId) {
        if (sessionId == null || sessionId.isBlank()) {
            return "-";
        }
        try {
            byte[] hash = MessageDigest.getInstance("SHA-256").digest(sessionId.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(hash, 0, 8);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 unavailable", e);
        }
    }

    static String decodedCookie(String cookie) {
        try {
            return new String(Base64.getDecoder().decode(cookie), StandardCharsets.UTF_8);
        } catch (IllegalArgumentException ignored) {
            return cookie;
        }
    }

    private static String gameCookie(HttpServletRequest request) {
        Cookie[] cookies = request.getCookies();
        if (cookies == null) {
            return null;
        }
        for (Cookie cookie : cookies) {
            if (GAME_COOKIE.equals(cookie.getName()) && cookie.getValue() != null && !cookie.getValue().isBlank()) {
                return cookie.getValue();
            }
        }
        return null;
    }

    private static UUID playerId(Session session) {
        Object value = session.getAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY);
        if (value instanceof SecurityContext context
                && context.getAuthentication() != null
                && context.getAuthentication().getPrincipal() instanceof PlayerPrincipal player) {
            return player.playerId();
        }
        return null;
    }

    private static void terminated(String sessionId, UUID playerId, Reason reason) {
        log.info("event=session_lifecycle action=TERMINATED reason={} sidFp={} player={}",
                reason, fingerprint(sessionId), value(playerId));
    }

    private static void failed(String sessionId, UUID playerId, Reason reason, RuntimeException error) {
        log.warn("event=session_lifecycle action=TERMINATE_FAILED reason={} sidFp={} player={} error={}",
                reason, fingerprint(sessionId), value(playerId), error.getClass().getSimpleName());
    }

    private static String value(UUID playerId) {
        return playerId == null ? "-" : playerId.toString();
    }
}
