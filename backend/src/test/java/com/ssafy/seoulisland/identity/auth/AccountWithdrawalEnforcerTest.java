package com.ssafy.seoulisland.identity.auth;

import static org.mockito.Mockito.*;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.session.FindByIndexNameSessionRepository;
import org.springframework.session.Session;
import com.ssafy.seoulisland.identity.PlayerDisconnector;

class AccountWithdrawalEnforcerTest {
    @SuppressWarnings("unchecked")
    private FindByIndexNameSessionRepository<Session> sessions() {
        var sessions=mock(FindByIndexNameSessionRepository.class);
        when(sessions.findByPrincipalName(anyString())).thenReturn(Map.of("session",mock(Session.class)));
        return sessions;
    }

    @Test void completed_sessions_are_not_deleted_again_but_late_connections_are_checked() {
        var sessions=sessions(); var sockets=mock(PlayerDisconnector.class);
        var enforcer=new AccountWithdrawalEnforcer(sessions,List.of(sockets),mock(JdbcClient.class),new SessionAudit());
        var event=new AccountWithdrawalService.Withdrawn(UUID.randomUUID());
        enforcer.withdrawn(event); enforcer.withdrawn(event);
        verify(sessions,times(1)).deleteById("session");
        verify(sockets,times(2)).disconnect(eq(event.playerId()),eq("deleted"),anyString());
    }

    @Test void session_delete_failure_is_retried_before_socket_cleanup() {
        var sessions=sessions(); var sockets=mock(PlayerDisconnector.class);
        doThrow(new IllegalStateException()).doNothing().when(sessions).deleteById("session");
        var enforcer=new AccountWithdrawalEnforcer(sessions,List.of(sockets),mock(JdbcClient.class),new SessionAudit());
        var event=new AccountWithdrawalService.Withdrawn(UUID.randomUUID());
        enforcer.withdrawn(event); verifyNoInteractions(sockets);
        enforcer.withdrawn(event);
        verify(sessions,times(2)).deleteById("session");
        verify(sockets).disconnect(eq(event.playerId()),eq("deleted"),anyString());
    }

    @Test void failed_socket_cleanup_does_not_skip_other_connections_and_is_retried() {
        var sessions=sessions(); var first=mock(PlayerDisconnector.class); var second=mock(PlayerDisconnector.class);
        when(first.disconnect(any(),anyString(),anyString())).thenThrow(new IllegalStateException()).thenReturn(1);
        var enforcer=new AccountWithdrawalEnforcer(sessions,List.of(first,second),mock(JdbcClient.class),new SessionAudit());
        var event=new AccountWithdrawalService.Withdrawn(UUID.randomUUID());
        enforcer.withdrawn(event); enforcer.withdrawn(event); enforcer.withdrawn(event);
        verify(first,times(3)).disconnect(eq(event.playerId()),eq("deleted"),anyString());
        verify(second,times(3)).disconnect(eq(event.playerId()),eq("deleted"),anyString());
    }
}
