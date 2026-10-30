package com.ssafy.seoulisland.survival;

import static org.junit.jupiter.api.Assertions.*;

import java.util.ArrayList;
import java.util.Map;
import org.junit.jupiter.api.Test;

class BattleCapacityRampRunnerTest {
    @Test void alternatesScenarioOrderAcrossTheThreeSeeds() {
        var plan = BattleCapacityRampRunner.planLevel(4);

        assertEquals(6, plan.size());
        assertEquals(new BattleCapacityRampRunner.RunSpec(4, 910, BattleCapacityRampRunner.Scenario.A_AI_COMBAT), plan.get(0));
        assertEquals(new BattleCapacityRampRunner.RunSpec(4, 910, BattleCapacityRampRunner.Scenario.B_EIGHT_INDEPENDENT_CONNECTIONS), plan.get(1));
        assertEquals(new BattleCapacityRampRunner.RunSpec(4, 911, BattleCapacityRampRunner.Scenario.B_EIGHT_INDEPENDENT_CONNECTIONS), plan.get(2));
        assertEquals(new BattleCapacityRampRunner.RunSpec(4, 911, BattleCapacityRampRunner.Scenario.A_AI_COMBAT), plan.get(3));
        assertEquals(new BattleCapacityRampRunner.RunSpec(4, 912, BattleCapacityRampRunner.Scenario.A_AI_COMBAT), plan.get(4));
        assertEquals(new BattleCapacityRampRunner.RunSpec(4, 912, BattleCapacityRampRunner.Scenario.B_EIGHT_INDEPENDENT_CONNECTIONS), plan.get(5));
        assertThrows(IllegalArgumentException.class, () -> BattleCapacityRampRunner.planLevel(7));
    }

    @Test void reachesSixteenRoomsWhenEveryRunPasses() {
        var observed = new ArrayList<BattleCapacityRampRunner.RunOutcome>();

        var result = BattleCapacityRampRunner.run(0, 1, "mixed", config -> Map.of("capacityGatePassed", true), observed::add);

        assertTrue(result.completedAllLevels());
        assertEquals(16, result.largestPassingRooms());
        assertNull(result.firstFailingRooms());
        assertEquals(BattleCapacityRampRunner.ROOM_LEVELS.size() * 6, result.outcomes().size());
        assertEquals(result.outcomes(), observed);
    }

    @Test void completesCurrentLevelThenStopsBeforeHigherRoomsOnGateFailure() {
        var visited = new ArrayList<Integer>();

        var result = BattleCapacityRampRunner.run(0, 1, "mixed", config -> {
            visited.add(config.rooms());
            return Map.of("capacityGatePassed", config.rooms() != 4 || config.seed() != 911 || config.bots());
        }, ignored -> {});

        assertFalse(result.completedAllLevels());
        assertEquals(3, result.largestPassingRooms());
        assertEquals(4, result.firstFailingRooms());
        assertEquals(24, visited.size());
        assertTrue(visited.stream().noneMatch(rooms -> rooms > 4));
    }

    @Test void abortsImmediatelyWhenProbeIntegrityFails() {
        var visited = new ArrayList<Integer>();

        var result = BattleCapacityRampRunner.run(0, 1, "mixed", config -> {
            visited.add(config.rooms());
            if (config.rooms() == 2) throw new IllegalStateException("connection lost");
            return Map.of("capacityGatePassed", true);
        }, ignored -> {});

        assertEquals(1, result.largestPassingRooms());
        assertEquals(2, result.firstFailingRooms());
        assertEquals(7, visited.size());
        assertTrue(result.outcomes().get(result.outcomes().size() - 1).error().contains("connection lost"));
    }
}
