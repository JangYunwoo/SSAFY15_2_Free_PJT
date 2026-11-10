package com.ssafy.seoulisland.identity.auth;

import java.util.List;
import com.ssafy.seoulisland.identity.PlayerDisconnector;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.session.FindByIndexNameSessionRepository;
import org.springframework.session.Session;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionalEventListener;

@Component
class AccountWithdrawalEnforcer {
    private static final Logger log=LoggerFactory.getLogger(AccountWithdrawalEnforcer.class);
    private final FindByIndexNameSessionRepository<? extends Session> sessions;
    private final List<PlayerDisconnector> disconnectors;
    private final org.springframework.jdbc.core.simple.JdbcClient db;
    private final SessionAudit sessionAudit;
    private final java.util.Set<java.util.UUID> processed=new java.util.HashSet<>();
    AccountWithdrawalEnforcer(FindByIndexNameSessionRepository<? extends Session> sessions, List<PlayerDisconnector> disconnectors,
                              org.springframework.jdbc.core.simple.JdbcClient db, SessionAudit sessionAudit) {
        this.sessions=sessions; this.disconnectors=disconnectors; this.db=db; this.sessionAudit=sessionAudit;
    }
    @TransactionalEventListener
    @org.springframework.transaction.annotation.Transactional(propagation=org.springframework.transaction.annotation.Propagation.REQUIRES_NEW)
    void withdrawn(AccountWithdrawalService.Withdrawn e) {
        enforce(e.playerId());
    }

    /** Other game nodes see the durable withdrawal even when their sockets are on another server. */
    @org.springframework.scheduling.annotation.Scheduled(fixedDelay=5000,initialDelay=5000)
    void poll() {
        try {
            for (java.util.UUID player:db.sql("SELECT player_id FROM account_withdrawals").query(java.util.UUID.class).list()) enforce(player);
        } catch (RuntimeException ex) { log.warn("withdrawal_poll_failed error={}",ex.getClass().getSimpleName()); }
    }

    private synchronized void enforce(java.util.UUID player) {
        if(!processed.contains(player)) {
            try {
                for (String id:sessions.findByPrincipalName(player.toString()).keySet())
                    sessionAudit.terminate(id,player,SessionAudit.Reason.ACCOUNT_WITHDRAWAL,() -> sessions.deleteById(id));
            } catch (RuntimeException ex) { log.warn("withdrawal_session_cleanup_failed player={} error={}",player,ex.getClass().getSimpleName()); return; }
        }
        // A socket whose handshake raced withdrawal may attach after the first cleanup.
        // Recheck connections each poll even after sessions have already been removed.
        boolean complete=true;
        for (PlayerDisconnector d:disconnectors) {
            try { d.disconnect(player,"deleted","계정 탈퇴가 완료됐어요."); }
            catch (RuntimeException ex) { complete=false; log.warn("withdrawal_disconnect_failed player={} via={}",player,d.getClass().getSimpleName()); }
        }
        if(complete) processed.add(player);
    }
}
