package com.ssafy.seoulisland;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

import org.junit.jupiter.api.Test;
import org.springframework.web.socket.WebSocketSession;

class IslandSocketCleanupTest {
    @Test void openSessionSendsByeAndCloses() throws Exception {
        var session = mock(WebSocketSession.class);
        when(session.isOpen()).thenReturn(true);
        IslandSocketTest.closeSession(session);
        verify(session).sendMessage(any());
        verify(session).close();
    }

    @Test void closedSessionDoesNotSend() throws Exception {
        var session = mock(WebSocketSession.class);
        IslandSocketTest.closeSession(session);
        verify(session, never()).sendMessage(any());
        verify(session).close();
    }

    @Test void closingBetweenCheckAndSendStillCloses() throws Exception {
        var session = mock(WebSocketSession.class);
        when(session.isOpen()).thenReturn(true, false);
        doThrow(new IllegalStateException("closed")).when(session).sendMessage(any());
        IslandSocketTest.closeSession(session);
        verify(session).close();
    }

    @Test void sendFailureOnOpenSessionIsNotHidden() throws Exception {
        var session = mock(WebSocketSession.class);
        when(session.isOpen()).thenReturn(true);
        doThrow(new IllegalStateException("send failed")).when(session).sendMessage(any());
        assertThatThrownBy(() -> IslandSocketTest.closeSession(session)).isInstanceOf(IllegalStateException.class);
        verify(session).close();
    }
}
