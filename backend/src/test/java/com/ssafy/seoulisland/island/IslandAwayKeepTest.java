package com.ssafy.seoulisland.island;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.stream.Stream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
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
import org.junit.jupiter.api.DisplayName;

/** 자리 비움(💤)이어도 섬에서 내보내지 않는다 (hotfix/keep-session). 꽉 찼을 때만 가장 오래 비운 주민부터 */
class IslandAwayKeepTest {

    final JsonMapper mapper = JsonMapper.builder().build();
    Island island;
    int seq;

    final class Member {
        final String sessionId = "w" + (seq++);
        final List<JsonNode> got = new CopyOnWriteArrayList<>();
        String id;

        Member(String nickname) throws Exception {
            PlayerPrincipal principal = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), nickname);
            WebSocketSession s = mock(WebSocketSession.class);
            when(s.getId()).thenReturn(sessionId);
            when(s.isOpen()).thenReturn(true);
            when(s.getPrincipal()).thenReturn(UsernamePasswordAuthenticationToken.authenticated(principal, null, List.of()));
            doAnswer(i -> {
                if (i.getArgument(0) instanceof TextMessage t) {
                    got.add(mapper.readTree(t.getPayload()));
                }
                return null;
            }).when(s).sendMessage(any());
            island.connect(s);
            island.receive(sessionId, mapper.valueToTree(Map.of("t", "hello", "look", Map.of(), "x", 0, "z", 0, "pl", "world")));
            JsonNode w = last("welcome");
            id = w == null ? null : w.path("you").stringValue();
        }

        void away() {
            island.receive(sessionId, mapper.valueToTree(Map.of("t", "away", "on", true)));
        }

        JsonNode last(String type) {
            return got.stream().filter(m -> type.equals(m.path("t").stringValue())).reduce((a, b) -> b).orElse(null);
        }

        boolean sentAway() {
            JsonNode bye = last("bye");
            return bye != null && "away".equals(bye.path("reason").stringValue());
        }
    }

    @SuppressWarnings("unchecked")
    void make(int maxPlayers, Duration awayCleanup) {
        StorageProperties storage = mock(StorageProperties.class);
        ObjectProvider<IslandEntryGate> gates = mock(ObjectProvider.class);
        when(gates.orderedStream()).thenAnswer(i -> Stream.empty());
        ObjectProvider<IslandChatGate> chatGates = mock(ObjectProvider.class);
        when(chatGates.orderedStream()).thenAnswer(i -> Stream.empty());
        island = new Island(mapper, maxPlayers, mock(IslandVehicles.class), mock(ObjectStorage.class), storage,
                mock(ObjectProvider.class), mock(PropertyVisits.class), mock(DrawnVehicleService.class),
                mock(ObjectProvider.class), gates, chatGates, mock(FriendCheck.class));
        island.sendWith(new IslandInterestTest.Direct());
        island.interest(true, 80, 200, Duration.ofSeconds(5));
        if (awayCleanup != null) {
            island.timing(Duration.ofSeconds(45), Duration.ofSeconds(15), Duration.ofSeconds(20), awayCleanup, "");
        }
    }

    @Test
    @DisplayName("기본값: 자리 비움이 오래 가도 sweep 이 내보내지 않는다")
    void awayIsKeptByDefault() throws Exception {
        make(50, null);
        Member a = new Member("a");
        a.away();
        Thread.sleep(30);
        island.sweep();
        assertThat(a.sentAway()).isFalse();
        assertThat(island.joinedCount()).isEqualTo(1);
    }

    @Test
    @DisplayName("away-cleanup 을 따로 주면 예전처럼 정리한다")
    void configuredCleanupStillWorks() throws Exception {
        make(50, Duration.ofMillis(1));
        Member a = new Member("a");
        a.away();
        Thread.sleep(30);
        island.sweep();
        assertThat(a.sentAway()).isTrue();
        assertThat(island.joinedCount()).isZero();
    }

    @Test
    @DisplayName("꽉 찼으면 새 주민을 위해 가장 오래 비운 주민부터 내보낸다")
    void fullIslandEvictsLongestAway() throws Exception {
        make(3, null);
        Member a = new Member("a");
        Member b = new Member("b");
        Member c = new Member("c");
        a.away();
        Thread.sleep(5);
        b.away();
        Member d = new Member("d");
        assertThat(d.id).as("자리를 만들어 들어온다").isNotNull();
        assertThat(a.sentAway()).as("가장 오래 비운 a").isTrue();
        assertThat(b.sentAway()).isFalse();
        assertThat(c.sentAway()).isFalse();
        assertThat(island.joinedCount()).isEqualTo(3);
    }

    @Test
    @DisplayName("꽉 찼는데 자리 비움이 없으면 예전처럼 새 주민을 돌려보낸다")
    void fullIslandWithoutAwayRejects() throws Exception {
        make(2, null);
        Member a = new Member("a");
        Member b = new Member("b");
        Member c = new Member("c");
        assertThat(c.id).isNull();
        assertThat(a.sentAway()).isFalse();
        assertThat(b.sentAway()).isFalse();
        assertThat(island.joinedCount()).isEqualTo(2);
    }
}
