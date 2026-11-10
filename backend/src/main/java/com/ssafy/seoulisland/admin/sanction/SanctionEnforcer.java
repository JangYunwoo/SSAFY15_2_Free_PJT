package com.ssafy.seoulisland.admin.sanction;

import com.ssafy.seoulisland.identity.PlayerDisconnector;
import com.ssafy.seoulisland.identity.auth.SessionAudit;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.session.FindByIndexNameSessionRepository;
import org.springframework.session.Session;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

/**
 * 제재가 커밋된 뒤 집행한다: 캐시 다시 계산 → (이용 정지면) 로그인 세션 삭제 + 모든 실시간 연결 끊기.
 *
 * <p>세션은 Spring Session JDBC 의 principal_name(= playerId, {@code PlayerPrincipal.getName()})으로 찾는다.
 * 지운 뒤에도 남은 요청은 {@link SanctionFilter} 가 막는다 (로그인 경쟁으로 새 세션이 생겨도).
 */
@Component
class SanctionEnforcer {

    private static final Logger log = LoggerFactory.getLogger(SanctionEnforcer.class);

    private final SanctionCache cache;
    private final FindByIndexNameSessionRepository<? extends Session> sessions;
    private final List<PlayerDisconnector> disconnectors;
    private final SessionAudit sessionAudit;

    SanctionEnforcer(SanctionCache cache, FindByIndexNameSessionRepository<? extends Session> sessions,
                     List<PlayerDisconnector> disconnectors, SessionAudit sessionAudit) {
        this.cache = cache;
        this.sessions = sessions;
        this.disconnectors = disconnectors;
        this.sessionAudit = sessionAudit;
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    void onChanged(SanctionService.SanctionChanged e) {
        cache.recompute(e.playerId());
        if (!e.issued() || !"GAME_BAN".equals(e.type())) {
            return;
        }
        int removed = 0;
        try {
            for (String id : sessions.findByPrincipalName(e.playerId().toString()).keySet()) {
                sessionAudit.terminate(id, e.playerId(), SessionAudit.Reason.GAME_BAN, () -> sessions.deleteById(id));
                removed++;
            }
        } catch (RuntimeException ex) {
            log.warn("event=ban_session_delete_failed player={} error={}", e.playerId(), ex.getClass().getSimpleName());
        }
        int closed = 0;
        for (PlayerDisconnector d : disconnectors) {
            try {
                closed += d.disconnect(e.playerId(), "banned", e.message());
            } catch (RuntimeException ex) {
                log.warn("event=ban_disconnect_failed player={} via={} error={}", e.playerId(), d.getClass().getSimpleName(),
                        ex.getClass().getSimpleName());
            }
        }
        log.info("event=ban_enforced player={} sessions={} connections={}", e.playerId(), removed, closed);
    }
}
