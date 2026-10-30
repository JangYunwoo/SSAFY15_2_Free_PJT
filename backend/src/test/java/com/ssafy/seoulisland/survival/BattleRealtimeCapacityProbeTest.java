package com.ssafy.seoulisland.survival;

import static org.junit.jupiter.api.Assertions.*;

import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.springframework.web.socket.TextMessage;

class BattleRealtimeCapacityProbeTest {
    @Test void acceptsSupportedWorkloadAndRejectsInvalidBounds() {
        assertDoesNotThrow(() -> new BattleRealtimeCapacityProbe.Config(6, 5, 20, false, 910, "mixed"));
        assertThrows(IllegalArgumentException.class, () -> new BattleRealtimeCapacityProbe.Config(0, 5, 20, false, 910, "mixed"));
        assertThrows(IllegalArgumentException.class, () -> new BattleRealtimeCapacityProbe.Config(17, 5, 20, false, 910, "mixed"));
        assertThrows(IllegalArgumentException.class, () -> new BattleRealtimeCapacityProbe.Config(6, -1, 20, false, 910, "mixed"));
        assertThrows(IllegalArgumentException.class, () -> new BattleRealtimeCapacityProbe.Config(6, 5, 0, false, 910, "mixed"));
        assertThrows(IllegalArgumentException.class, () -> new BattleRealtimeCapacityProbe.Config(6, 5, 115, false, 910, "mixed"));
        assertThrows(IllegalArgumentException.class, () -> new BattleRealtimeCapacityProbe.Config(6, 5, 20, false, 910, "unknown"));
    }

    @Test void countsOnlyStateDeliveriesInsideMeasurementWindow() {
        var sink = new BattleRealtimeCapacityProbe.Sink("test", UUID.randomUUID());
        String state = "{\"t\":\"state\",\"room\":{\"name\":\"경기\"}}";
        sink.sendMessage(new TextMessage("{\"t\":\"welcome\"}"));
        sink.sendMessage(new TextMessage(state));
        assertTrue(sink.welcome);
        assertEquals(0, sink.states);
        long now = System.nanoTime();
        sink.begin(now, Long.MAX_VALUE);
        sink.sendMessage(new TextMessage(state));
        assertEquals(1, sink.states);
        assertEquals(state.getBytes(StandardCharsets.UTF_8).length, sink.bytes);
        assertEquals(state, sink.lastState);
        sink.end(System.nanoTime() - TimeUnit.SECONDS.toNanos(1));
        sink.sendMessage(new TextMessage(state));
        assertEquals(1, sink.states);
    }

    @Test void exposesDeniedMessagesAndFailsClosedDelivery() {
        var sink = new BattleRealtimeCapacityProbe.Sink("test", UUID.randomUUID());
        sink.sendMessage(new TextMessage("{\"t\":\"denied\",\"message\":\"invalid input\"}"));
        assertEquals(1, sink.errors);
        sink.close();
        assertThrows(IllegalStateException.class, () -> sink.sendMessage(new TextMessage("{\"t\":\"state\"}")));
    }

    @Test void passesOnlyWhenEveryCapacityGatePasses() {
        var passing = BattleRealtimeCapacityProbe.evaluateGates(new BattleRealtimeCapacityProbe.GateInput(
            49.9, 74.9, .009, 49.9, .98, 9.5, 199.9, 0, 0));

        assertTrue(passing.passed());
        assertTrue(passing.asMap().values().stream().allMatch(Boolean.TRUE::equals));
    }

    @Test void rejectsEachCapacityGateAtItsFailureBoundary() {
        var failures = new BattleRealtimeCapacityProbe.GateInput[] {
            new BattleRealtimeCapacityProbe.GateInput(50, 74.9, .009, 49.9, .98, 9.5, 199.9, 0, 0),
            new BattleRealtimeCapacityProbe.GateInput(49.9, 75, .009, 49.9, .98, 9.5, 199.9, 0, 0),
            new BattleRealtimeCapacityProbe.GateInput(49.9, 74.9, .01, 49.9, .98, 9.5, 199.9, 0, 0),
            new BattleRealtimeCapacityProbe.GateInput(49.9, 74.9, .009, 50, .98, 9.5, 199.9, 0, 0),
            new BattleRealtimeCapacityProbe.GateInput(49.9, 74.9, .009, 49.9, .979, 9.5, 199.9, 0, 0),
            new BattleRealtimeCapacityProbe.GateInput(49.9, 74.9, .009, 49.9, .98, 9.49, 199.9, 0, 0),
            new BattleRealtimeCapacityProbe.GateInput(49.9, 74.9, .009, 49.9, .98, 9.5, 200, 0, 0),
            new BattleRealtimeCapacityProbe.GateInput(49.9, 74.9, .009, 49.9, .98, 9.5, 199.9, 1, 0),
            new BattleRealtimeCapacityProbe.GateInput(49.9, 74.9, .009, 49.9, .98, 9.5, 199.9, 0, 1)
        };

        for (var failure : failures) assertFalse(BattleRealtimeCapacityProbe.evaluateGates(failure).passed());
    }
}
