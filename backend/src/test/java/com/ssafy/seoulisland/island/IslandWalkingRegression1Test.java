package com.ssafy.seoulisland.island;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Stream;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;

import com.ssafy.seoulisland.drawnvehicle.DrawnVehicleService;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.property.PropertyVisits;
import com.ssafy.seoulisland.storage.ObjectStorage;
import com.ssafy.seoulisland.storage.StorageProperties;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

// Regression: ISSUE-001 — parked/removed cars must not leave walking checkpoints blocked.
// Found by /qa on 2026-10-30
// Report: .gstack/qa-reports/walking-20261030/qa-report-walking-2026-10-30.md
class IslandWalkingRegression1Test {
    final JsonMapper mapper = JsonMapper.builder().build();
    Island island;
    int sequence;

    @SuppressWarnings("unchecked")
    @BeforeEach
    void setUp() {
        ObjectProvider<IslandEntryGate> gates = mock(ObjectProvider.class);
        when(gates.orderedStream()).thenAnswer(i -> Stream.empty());
        ObjectProvider<IslandChatGate> chatGates = mock(ObjectProvider.class);
        when(chatGates.orderedStream()).thenAnswer(i -> Stream.empty());
        FriendCheck friends = mock(FriendCheck.class);
        when(friends.friends(any(), any())).thenReturn(true);
        island = new Island(mapper, 50, mock(IslandVehicles.class), mock(ObjectStorage.class),
                mock(StorageProperties.class), mock(ObjectProvider.class), mock(PropertyVisits.class),
                mock(DrawnVehicleService.class), mock(ObjectProvider.class), gates, chatGates, friends);
        island.sendWith(new IslandInterestTest.Direct());
    }

    final class Member {
        final UUID playerId = UUID.randomUUID();
        final String sessionId = "walking-" + sequence++;
        final List<JsonNode> messages = new ArrayList<>();
        final int protocol;
        final String residentId;

        Member(int protocol) throws Exception {
            this.protocol = protocol;
            WebSocketSession session = mock(WebSocketSession.class);
            when(session.getId()).thenReturn(sessionId);
            when(session.isOpen()).thenReturn(true);
            var principal = new PlayerPrincipal(UUID.randomUUID(), playerId, sessionId);
            when(session.getPrincipal()).thenReturn(
                    UsernamePasswordAuthenticationToken.authenticated(principal, null, List.of()));
            doAnswer(i -> {
                if (i.getArgument(0) instanceof TextMessage text) messages.add(mapper.readTree(text.getPayload()));
                return null;
            }).when(session).sendMessage(any());
            island.connect(session);
            send(Map.of("t", "hello", "look", Map.of(), "x", 0, "z", 0, "pl", "world", "v", protocol));
            residentId = last("welcome").path("you").stringValue();
        }

        void send(Map<String, Object> message) {
            island.receive(sessionId, mapper.valueToTree(message));
        }

        void move(double x, double[] car, boolean driving) {
            if (protocol == 1) {
                Map<String, Object> message = new LinkedHashMap<>(Map.of(
                        "t", "move", "x", x, "y", 0, "z", 0, "yaw", 0, "a", "walk", "pl", "world"));
                message.put("car", car == null ? null : Map.of("x", car[0], "z", car[1], "h", car[2], "d", driving));
                send(message);
            } else {
                island.receiveBinary(sessionId, ByteBuffer.wrap(IslandWire.move(
                        x, 0, 0, 0, "walk", car, driving, protocol == 3 ? 1234 : IslandWire.NO_TS)));
            }
            island.tick();
        }

        JsonNode last(String type) {
            return messages.stream().filter(m -> type.equals(m.path("t").stringValue()))
                    .reduce((a, b) -> b).orElseThrow();
        }
    }

    @ParameterizedTest
    @CsvSource({"1,false", "2,false", "3,false", "1,true", "2,true", "3,true"})
    void removingADrivenCarClearsDrivingAndPreservesSubsequentWalking(int protocol, boolean queued) throws Exception {
        island.singleWriter(queued);
        Member player = new Member(protocol);
        player.move(1, new double[] {1, 0, 0}, true);
        assertThat(island.drivingOf(player.playerId)).isTrue();
        assertThat(island.walkingRevisionOf(player.playerId)).isPositive();

        player.move(2, null, false);
        long afterExit = island.walkingRevisionOf(player.playerId);
        assertThat(island.drivingOf(player.playerId)).as("the car was dismissed on exit").isFalse();
        for (int x = 3; x <= 12; x++) player.move(x, null, false);
        assertThat(island.walkingRevisionOf(player.playerId)).as("walking after exit keeps checkpoint evidence valid")
                .isEqualTo(afterExit);
    }

    @ParameterizedTest
    @CsvSource({"1,false", "2,false", "3,false", "1,true", "2,true", "3,true"})
    void aParkedCarDoesNotCountAsDrivingOrInvalidateWalking(int protocol, boolean queued) throws Exception {
        island.singleWriter(queued);
        Member player = new Member(protocol);
        player.move(1, null, false);
        assertThat(island.drivingOf(player.playerId)).isFalse();
        assertThat(island.walkingRevisionOf(player.playerId)).isZero();
        player.move(2, new double[] {2, 0, 0}, true);
        player.move(3, new double[] {2, 0, 0}, false);
        long afterExit = island.walkingRevisionOf(player.playerId);
        assertThat(island.drivingOf(player.playerId)).as("visible parked car is not a rider").isFalse();
        for (int x = 4; x <= 13; x++) player.move(x, new double[] {2, 0, 0}, false);
        assertThat(island.walkingRevisionOf(player.playerId)).isEqualTo(afterExit);

        player.move(14, new double[] {14, 0, 0}, true);
        assertThat(island.drivingOf(player.playerId)).isTrue();
        assertThat(island.walkingRevisionOf(player.playerId)).isGreaterThan(afterExit);
        player.move(15, null, false);
        long beforeJump = island.walkingRevisionOf(player.playerId);
        player.move(24, null, false);
        assertThat(island.walkingRevisionOf(player.playerId)).as("teleport still invalidates the attempt")
                .isGreaterThan(beforeJump);
    }

    @ParameterizedTest
    @CsvSource({"1,false", "2,false", "3,false", "1,true", "2,true", "3,true"})
    void passengersRemainBlockedUntilTheyLeaveTheCar(int protocol, boolean queued) throws Exception {
        island.singleWriter(queued);
        Member driver = new Member(protocol);
        Member rider = new Member(protocol);
        driver.move(0, new double[] {0, 0, 0}, true);
        rider.send(Map.of("t", "ride.ask", "to", driver.residentId));
        driver.send(Map.of("t", "ride.answer", "req", driver.last("ride.req").path("req").stringValue(), "ok", true));
        assertThat(island.drivingOf(rider.playerId)).isTrue();
        long beforeRide = island.walkingRevisionOf(rider.playerId);
        rider.move(1, null, false);
        assertThat(island.walkingRevisionOf(rider.playerId)).isGreaterThan(beforeRide);
        rider.send(Map.of("t", "ride.leave"));
        rider.move(1, null, false);
        long afterExit = island.walkingRevisionOf(rider.playerId);
        assertThat(island.drivingOf(rider.playerId)).isFalse();
        rider.move(2, null, false);
        assertThat(island.walkingRevisionOf(rider.playerId)).isEqualTo(afterExit);
    }
}
