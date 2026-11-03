package com.ssafy.seoulisland.identity.auth;

import com.ssafy.seoulisland.identity.PlayerDisconnector;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

@Component
class PasswordResetConnections {

    private static final Logger log = LoggerFactory.getLogger(PasswordResetConnections.class);
    private final List<PlayerDisconnector> disconnectors;

    PasswordResetConnections(List<PlayerDisconnector> disconnectors) {
        this.disconnectors = disconnectors;
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    void onReset(PasswordResetService.ResetCompleted reset) {
        for (PlayerDisconnector disconnector : disconnectors) {
            try {
                disconnector.disconnect(reset.playerId(), "password_reset", "비밀번호가 바뀌었어요. 다시 로그인해 주세요.");
            } catch (RuntimeException e) {
                log.warn("event=password_reset_disconnect_failed player={} via={} error={}", reset.playerId(),
                        disconnector.getClass().getSimpleName(), e.getClass().getSimpleName());
            }
        }
    }
}
