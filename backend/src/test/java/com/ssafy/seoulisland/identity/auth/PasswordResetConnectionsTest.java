package com.ssafy.seoulisland.identity.auth;

import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

import com.ssafy.seoulisland.identity.PlayerDisconnector;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class PasswordResetConnectionsTest {

    @Test
    void attemptsEveryTransportEvenWhenOneDisconnectorFails() {
        UUID playerId = UUID.randomUUID();
        PlayerDisconnector broken = mock(PlayerDisconnector.class);
        PlayerDisconnector game = mock(PlayerDisconnector.class);
        doThrow(new IllegalStateException("unavailable")).when(broken)
                .disconnect(eq(playerId), eq("password_reset"), contains("다시 로그인"));
        new PasswordResetConnections(List.of(broken, game)).onReset(new PasswordResetService.ResetCompleted(playerId));
        verify(broken).disconnect(eq(playerId), eq("password_reset"), contains("다시 로그인"));
        verify(game).disconnect(eq(playerId), eq("password_reset"), contains("다시 로그인"));
    }
}
