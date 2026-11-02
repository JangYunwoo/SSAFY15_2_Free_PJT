package com.ssafy.seoulisland.casino;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.Optional;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.simple.JdbcClient;

import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;

class CasinoInteriorAccessTest {
    @Test
    void slotSpinInsideCasinoReachesServerResultInsteadOfEntranceError() {
        Island island = mock(Island.class);
        JdbcClient db = mock(JdbcClient.class, org.mockito.Mockito.RETURNS_DEEP_STUBS);
        BusinessOperations operations = mock(BusinessOperations.class);
        UUID account = UUID.randomUUID();
        UUID player = UUID.randomUUID();
        BusinessOperations.Result expected = new BusinessOperations.Result(201, null);
        when(island.atPokerCasino(account)).thenReturn(true);
        when(db.sql(anyString()).param(account).query(UUID.class).optional()).thenReturn(Optional.of(player));
        when(operations.execute(eq(player), eq("CASINO_SPIN"), eq("spin-test"), anyString(), eq(201), any()))
                .thenReturn(expected);

        assertSame(expected, new CasinoService(db, operations, island, true, null).spin(account, "spin-test"));
        verify(island).atPokerCasino(account);
        verify(island, never()).atGangwonCasino(account);
    }

    @Test
    void slotAcceptsResidentInsideCasino() {
        Island island = mock(Island.class);
        UUID account = UUID.randomUUID();
        when(island.atPokerCasino(account)).thenReturn(true);
        CasinoService service = new CasinoService(null, null, island, true, null);

        assertDoesNotThrow(() -> service.requireInsideCasino(account));
        verify(island).atPokerCasino(account);
    }

    @Test
    void slotRejectsResidentOutsideCasino() {
        Island island = mock(Island.class);
        UUID account = UUID.randomUUID();
        CasinoService service = new CasinoService(null, null, island, true, null);

        ApiProblem problem = assertThrows(ApiProblem.class, () -> service.requireInsideCasino(account));
        assertEquals(403, problem.status());
        assertEquals("CASINO_TOO_FAR", problem.code());
        verify(island).atPokerCasino(account);
    }
}
