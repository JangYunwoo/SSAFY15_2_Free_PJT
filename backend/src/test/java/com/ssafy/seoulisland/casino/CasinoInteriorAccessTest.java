package com.ssafy.seoulisland.casino;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.UUID;

import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;

class CasinoInteriorAccessTest {
    @Test
    void slotAcceptsResidentInsideCasino() {
        Island island = mock(Island.class);
        UUID account = UUID.randomUUID();
        when(island.atPokerCasino(account)).thenReturn(true);
        CasinoService service = new CasinoService(null, null, island, true);

        assertDoesNotThrow(() -> service.requireInsideCasino(account));
        verify(island).atPokerCasino(account);
    }

    @Test
    void slotRejectsResidentOutsideCasino() {
        Island island = mock(Island.class);
        UUID account = UUID.randomUUID();
        CasinoService service = new CasinoService(null, null, island, true);

        ApiProblem problem = assertThrows(ApiProblem.class, () -> service.requireInsideCasino(account));
        assertEquals(403, problem.status());
        assertEquals("CASINO_TOO_FAR", problem.code());
        verify(island).atPokerCasino(account);
    }
}
