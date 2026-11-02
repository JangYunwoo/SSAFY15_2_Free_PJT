package com.ssafy.seoulisland.island;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

import com.ssafy.seoulisland.drawnvehicle.DrawnVehicleService;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.ops.TickDbGuard;
import com.ssafy.seoulisland.ops.TickSchedulers;
import com.ssafy.seoulisland.property.PropertyVisits;
import com.ssafy.seoulisland.storage.ObjectStorage;
import com.ssafy.seoulisland.storage.StorageProperties;
import com.zaxxer.hikari.HikariDataSource;
import java.nio.ByteBuffer;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.stream.Stream;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.socket.WebSocketSession;
import tools.jackson.databind.json.JsonMapper;

class IslandSpaceAdmissionTest {
    final JsonMapper mapper = JsonMapper.builder().build();
    final PropertyVisits visits = mock(PropertyVisits.class);
    final UUID player = UUID.randomUUID();
    final UUID space = UUID.randomUUID();
    final AtomicBoolean allowed = new AtomicBoolean(true);
    final Instant start = Instant.parse("2026-10-31T00:00:00Z");
    Island island;
    TickDbGuard guard;
    HikariDataSource dataSource;
    ThreadPoolTaskScheduler ticks;
    JdbcClient db;

    @SuppressWarnings("unchecked")
    @BeforeEach
    void setUp() {
        ObjectProvider<IslandEntryGate> gates = mock(ObjectProvider.class);
        when(gates.orderedStream()).thenAnswer(i -> Stream.empty());
        ObjectProvider<IslandChatGate> chatGates = mock(ObjectProvider.class);
        when(chatGates.orderedStream()).thenAnswer(i -> Stream.empty());
        island = new Island(mapper, 50, mock(IslandVehicles.class), mock(ObjectStorage.class),
                mock(StorageProperties.class), mock(ObjectProvider.class), visits,
                mock(DrawnVehicleService.class), mock(ObjectProvider.class), gates, chatGates, mock(FriendCheck.class));
        island.sendWith(new IslandInterestTest.Direct());
        island.singleWriter(true);
        clock(0);
        guard = new TickDbGuard("fail", mock(ObjectProvider.class));
        HikariDataSource raw = new HikariDataSource();
        raw.setJdbcUrl("jdbc:h2:mem:" + UUID.randomUUID());
        dataSource = (HikariDataSource) guard.postProcessAfterInitialization(raw, "admissionDataSource");
        db = JdbcClient.create(dataSource);
        when(visits.present(any(), any())).thenAnswer(i -> {
            db.sql("SELECT 1").query(Integer.class).single();
            return allowed.get();
        });
        ticks = new TickSchedulers().gameTickScheduler(1, Duration.ZERO);
        ticks.initialize();
    }

    @AfterEach
    void close() {
        ticks.shutdown();
        island.stopSender();
        dataSource.close();
    }

    void clock(long millis) {
        ReflectionTestUtils.setField(island, "spaceClock", Clock.fixed(start.plusMillis(millis), ZoneOffset.UTC));
    }

    void connect(boolean member, String place) {
        connect("member", member, place);
    }

    void connect(String sessionId, boolean member, String place) {
        open(sessionId, member);
        island.receive(sessionId, mapper.valueToTree(Map.of("t", "hello", "name", "member", "v", 2, "pl", place)));
    }

    void open(String sessionId, boolean member) {
        WebSocketSession session = mock(WebSocketSession.class);
        when(session.getId()).thenReturn(sessionId);
        when(session.isOpen()).thenReturn(true);
        if (member) when(session.getPrincipal()).thenReturn(UsernamePasswordAuthenticationToken.authenticated(
                new PlayerPrincipal(UUID.randomUUID(), player, "member"), null, List.of()));
        island.connect(session);
    }

    @SuppressWarnings("unchecked")
    Resident resident() {
        return ((Map<String, Resident>) ReflectionTestUtils.getField(island, "residents")).get("member");
    }

    void move(String place, double x) {
        island.receive("member", mapper.valueToTree(Map.of("t", "move", "pl", place, "x", x)));
    }

    void tick() throws Exception {
        ticks.submit(() -> {
            assertThat(TickDbGuard.onTickThread()).isTrue();
            island.tick();
        }).get(5, TimeUnit.SECONDS);
        assertThat(guard.violations()).isZero();
    }

    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void approvedMoveUsesOffTickDatabaseAndOnlyTickAppliesQueuedPose(boolean queued) throws Exception {
        island.singleWriter(queued);
        connect(true, "world");
        move("space:" + space, 12);
        if (queued) {
            assertThat(resident().place).isEqualTo("world");
            assertThat(resident().x).isZero();
        }
        tick();
        assertThat(resident().place).isEqualTo("space:" + space);
        assertThat(resident().x).isEqualTo(12);
        verify(visits).present(player, space);
    }

    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void jsonAuthorizationSurvivesFollowingBinaryMoves(boolean admission) throws Exception {
        allowed.set(admission);
        connect(true, "world");
        move("space:" + space, 12);
        island.receiveBinary("member", ByteBuffer.wrap(IslandWire.move(15, 0, 0, 0, "walk", null, false, IslandWire.NO_TS)));
        island.receiveBinary("member", ByteBuffer.wrap(IslandWire.move(18, 0, 0, 0, "walk", null, false, IslandWire.NO_TS)));
        tick();
        assertThat(resident().place).isEqualTo(admission ? "space:" + space : "shop:home");
        assertThat(resident().x).isEqualTo(18);
    }

    @Test
    void expiresBeforeDrainAndRechecksRevocationOnNextMove() throws Exception {
        connect(true, "world");
        move("space:" + space, 1);
        clock(1000);
        tick();
        assertThat(resident().place).isEqualTo("shop:home");
        move("space:" + space, 2);
        tick();
        assertThat(resident().place).isEqualTo("space:" + space);
        allowed.set(false);
        clock(2000);
        move("space:" + space, 3);
        tick();
        assertThat(resident().place).isEqualTo("shop:home");
        verify(visits, times(3)).present(player, space);
    }

    @Test
    void cachesForAtMostOneSecondAndHelloUsesSameAdmission() throws Exception {
        connect(true, "space:" + space);
        assertThat(resident().place).isEqualTo("space:" + space);
        clock(999);
        move("space:" + space, 2);
        tick();
        verify(visits).present(player, space);
        clock(1000);
        allowed.set(false);
        move("space:" + space, 3);
        tick();
        assertThat(resident().place).isEqualTo("shop:home");
        verify(visits, times(2)).present(player, space);
    }

    @Test
    void guestAndMalformedSpaceCannotClaimPrivatePlace() throws Exception {
        connect(false, "world");
        move("space:" + space, 1);
        tick();
        assertThat(resident().place).isEqualTo("shop:home");
        move("space:" + "-".repeat(36), 2);
        tick();
        assertThat(resident().place).isEqualTo("shop:home");
        verifyNoInteractions(visits);
    }

    @Test
    void claimedIdentityAndApprovalCannotOverrideAuthenticatedAdmission() throws Exception {
        allowed.set(false);
        connect(true, "world");
        island.receive("member", mapper.valueToTree(Map.of("t", "move", "pl", "space:" + space,
                "playerId", UUID.randomUUID().toString(), "spaceAllowed", true)));
        tick();
        assertThat(resident().place).isEqualTo("shop:home");
        verify(visits).present(player, space);
    }

    @Test
    void moveBeforeHelloCannotRequestAdmission() throws Exception {
        open("member", true);
        move("space:" + space, 12);
        tick();
        assertThat(island.joinedCount()).isZero();
        assertThat(resident().place).isEqualTo("world");
        verifyNoInteractions(visits);
    }

    @Test
    void queuedMoveAfterByeCannotRestoreResident() throws Exception {
        connect(true, "world");
        move("space:" + space, 12);
        island.receive("member", mapper.valueToTree(Map.of("t", "bye")));
        move("space:" + space, 13);
        tick();
        assertThat(island.joinedCount()).isZero();
        assertThat(island.positionOf(player)).isNull();
    }

    @Test
    void queuedApprovalCannotAuthorizeReplacementResidentWithSameSessionKey() throws Exception {
        connect(true, "world");
        move("space:" + space, 12);
        connect(true, "world");
        tick();
        assertThat(resident().place).isEqualTo("shop:home");
        verify(visits).present(player, space);
    }

    @Test
    void resumeDropsOldSocketMoveAndRechecksExpiredHomeAdmission() throws Exception {
        connect(true, "world");
        Resident original = resident();
        move("space:" + space, 12);
        island.disconnect("member");
        allowed.set(false);
        clock(1000);
        connect("resumed", true, "space:" + space);
        tick();
        assertThat(island.joinedCount()).isEqualTo(1);
        assertThat(original.session.getId()).isEqualTo("resumed");
        assertThat(original.place).isEqualTo("shop:home");
        assertThat(original.x).isZero();
        verify(visits, times(2)).present(player, space);
    }

    @Test
    void databaseFailureIsPropagatedAndCannotCreateAdmission() throws Exception {
        connect(true, "world");
        when(visits.present(player, space)).thenThrow(new IllegalStateException("database unavailable"));
        assertThatThrownBy(() -> move("space:" + space, 1)).hasMessage("database unavailable");
        tick();
        assertThat(resident().place).isEqualTo("world");
        assertThat(resident().spaceAuthorization).isNull();
    }

    @Test
    void admissionDatabaseWorkDoesNotHoldIslandLock() throws Exception {
        connect(true, "world");
        when(visits.present(player, space)).thenAnswer(i -> {
            assertThat(Thread.holdsLock(island)).isFalse();
            tick();
            return true;
        });
        move("space:" + space, 1);
        tick();
        assertThat(resident().place).isEqualTo("space:" + space);
    }
}
