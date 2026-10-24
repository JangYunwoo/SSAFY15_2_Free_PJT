package com.ssafy.seoulisland.casino.roulette;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.Mockito.RETURNS_DEEP_STUBS;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.security.crypto.password.PasswordEncoder;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.BusinessOperations;

class RouletteRulesTest {
    @Test void aNewRoomShowsRoundOneAndContinuingRoomsAdvanceOnlyAfterACompletedRound() {
        assertEquals(1, RouletteService.displayRoundNo("START", 0));
        assertEquals(1, RouletteService.displayRoundNo("BETTING", 1));
        assertEquals(1, RouletteService.displayRoundNo("COMPLETE", 1));
        assertEquals(2, RouletteService.displayRoundNo("START", 1));
    }

    @Test void roomNameUsesACreatorDefaultAndRejectsOverlongNames() {
        assertEquals("민수의 룰렛", RouletteService.roomName(" ", "민수"));
        assertEquals("친구방", RouletteService.roomName(" 친구방 ", "민수"));
        assertThrows(RuntimeException.class, () -> RouletteService.roomName("가".repeat(31), "민수"));
    }

    @Test void variableWagerHasNoFixedGameCapButCannotOverflowATwentyTimesPrize() {
        assertTrue(RouletteRules.validWager(1L));
        assertTrue(RouletteRules.validWager(10_000L));
        assertTrue(RouletteRules.validWager(10_001L));
        assertTrue(RouletteRules.validWager(RouletteRules.MAX_SAFE_WAGER));
        assertFalse(RouletteRules.validWager(null));
        assertFalse(RouletteRules.validWager(0L));
        assertFalse(RouletteRules.validWager(RouletteRules.MAX_SAFE_WAGER + 1));
    }

    @Test void warningCountStartsAfterTheMostRecentThirtyMinuteBlock() {
        JdbcClient db = mock(JdbcClient.class, RETURNS_DEEP_STUBS);
        UUID player = UUID.randomUUID();
        when(db.sql(contains("max(blocked_until)")).params(player, player).query(Long.class).single()).thenReturn(0L);
        RouletteService service = new RouletteService(db, mock(BusinessOperations.class), mock(Island.class),
                mock(PlatformTransactionManager.class), mock(PasswordEncoder.class), true);
        assertEquals(0L, service.warningCount(player));
        verify(db).sql(contains("w.warned_at > coalesce"));
    }

    @Test void thirtyVisibleSectorsAndWeightedOddsReturnEightyTwoPercent() {
        assertEquals(30, RouletteRules.SEGMENTS);
        assertEquals(0.82, RouletteRules.expectedMultiplier(), 0.000001);
        int[] counts = new int[21];
        for (int stop = 0; stop < RouletteRules.SEGMENTS; stop++) counts[RouletteRules.multiplier(stop)]++;
        assertEquals(18, counts[0]);
        assertEquals(7, counts[1]);
        assertEquals(2, counts[3]);
        assertEquals(1, counts[5]);
        assertEquals(1, counts[10]);
        assertEquals(1, counts[20]);

        int[] expectedTickets = {625, 260, 70, 30, 10, 5};
        int[] actualTickets = new int[expectedTickets.length];
        for (int ticket = 0; ticket < RouletteRules.TOTAL_WEIGHT; ticket++)
            actualTickets[RouletteRules.weightedOutcome(ticket)]++;
        assertArrayEquals(expectedTickets, actualTickets);
        assertThrows(IllegalArgumentException.class, () -> RouletteRules.weightedOutcome(-1));
        assertThrows(IllegalArgumentException.class,
                () -> RouletteRules.weightedOutcome(RouletteRules.TOTAL_WEIGHT));
    }

    @Test void v59OutcomeCodeAndRoundIdReconstructMatchingVisualSector() {
        UUID round = UUID.randomUUID();
        int[] multipliers = {0, 1, 3, 5, 10, 20};
        for (int outcome = 0; outcome < multipliers.length; outcome++) {
            int segment = RouletteRules.visualSegment(round, outcome);
            assertEquals(multipliers[outcome], RouletteRules.multiplier(segment));
            assertEquals(segment, RouletteRules.visualSegment(round, outcome));
            assertEquals(segment, RouletteRules.visualSegmentForMultiplier(round, multipliers[outcome]));
        }
        assertThrows(IllegalArgumentException.class, () -> RouletteRules.visualSegment(round, 6));
    }
}
