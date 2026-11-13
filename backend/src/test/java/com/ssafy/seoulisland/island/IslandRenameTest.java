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

/** 닉네임 변경 (커밋 뒤 IslandNicknameRelay → Island.renamed): 다시 접속하지 않아도 이름표 · 채팅 이름이 바뀐다 */
class IslandRenameTest {

    final JsonMapper mapper = JsonMapper.builder().build();
    Island island;
    int seq;

    final class Member {
        final String sessionId = "s" + (seq++);
        final List<JsonNode> got = new CopyOnWriteArrayList<>();
        final PlayerPrincipal principal;
        String id;

        Member(String nickname) throws Exception {
            principal = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), nickname);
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
            island.receive(sessionId, mapper.valueToTree(Map.of("t", "hello", "name", "보낸이름", "look", Map.of(), "x", 0, "z", 0, "pl", "world")));
            id = last("welcome").path("you").stringValue();
        }

        JsonNode last(String type) {
            return got.stream().filter(m -> type.equals(m.path("t").stringValue())).reduce((a, b) -> b).orElse(null);
        }
    }

    @SuppressWarnings("unchecked")
    @BeforeEach
    void setUp() {
        StorageProperties storage = mock(StorageProperties.class);
        ObjectProvider<IslandEntryGate> gates = mock(ObjectProvider.class);
        when(gates.orderedStream()).thenAnswer(i -> Stream.empty());
        ObjectProvider<IslandChatGate> chatGates = mock(ObjectProvider.class);
        when(chatGates.orderedStream()).thenAnswer(i -> Stream.empty());
        island = new Island(mapper, 50, mock(IslandVehicles.class), mock(ObjectStorage.class), storage,
                mock(ObjectProvider.class), mock(PropertyVisits.class), mock(DrawnVehicleService.class),
                mock(ObjectProvider.class), gates, chatGates, mock(FriendCheck.class));
        island.sendWith(new IslandInterestTest.Direct());
        island.interest(true, 80, 200, Duration.ofSeconds(5));
        island.singleWriter(true);
    }

    @Test
    @DisplayName("닉네임을 바꾸면 본인과 다른 주민 모두 { t:name } 를 받고, 그 뒤 채팅 · 새로 들어온 주민 목록도 새 이름")
    void renameReachesEveryoneAndSticks() throws Exception {
        Member a = new Member("옛이름"), b = new Member("친구");

        island.renamed(a.principal.playerId(), "새이름");

        for (Member who : List.of(a, b)) {
            JsonNode msg = who.last("name");
            assertThat(msg).as("이름 바뀜 알림").isNotNull();
            assertThat(msg.path("id").stringValue()).isEqualTo(a.id);
            assertThat(msg.path("name").stringValue()).isEqualTo("새이름");
            assertThat(msg.path("m").stringValue()).isEqualTo("새이름");
        }
        assertThat(island.nameOf(a.principal.playerId())).isEqualTo("새이름");

        island.receive(a.sessionId, mapper.valueToTree(Map.of("t", "chat", "text", "안녕")));
        assertThat(b.last("chat").path("name").stringValue()).isEqualTo("새이름");

        Member c = new Member("늦게옴");
        JsonNode seen = null;
        for (JsonNode p : c.last("welcome").path("players")) {
            if (a.id.equals(p.path("id").stringValue())) {
                seen = p;
            }
        }
        assertThat(seen).as("새로 들어온 주민의 목록").isNotNull();
        assertThat(seen.path("name").stringValue()).isEqualTo("새이름");
        assertThat(seen.path("m").stringValue()).isEqualTo("새이름");
    }

    @Test
    @DisplayName("같은 이름 · 섬에 없는 회원이면 아무것도 보내지 않음")
    void noOpWhenUnchangedOrAbsent() throws Exception {
        Member a = new Member("그대로");
        island.renamed(a.principal.playerId(), "그대로");
        island.renamed(UUID.randomUUID(), "남의이름");
        assertThat(a.last("name")).isNull();
    }

    @Test
    @DisplayName("카지노 활동은 다른 주민·새 접속에 전달되고 중복·임의 상태는 무시하며 종료 시 지운다")
    void casinoActivityStatus() throws Exception {
        Member a = new Member("플레이어"), b = new Member("친구");
        island.receive(a.sessionId, mapper.valueToTree(Map.of("t", "status", "s", "casino_playing")));
        assertThat(b.last("status").path("s").asString()).isEqualTo("casino_playing");
        int count = b.got.size();
        island.receive(a.sessionId, mapper.valueToTree(Map.of("t", "status", "s", "casino_playing")));
        island.receive(a.sessionId, mapper.valueToTree(Map.of("t", "status", "s", "unknown_activity")));
        assertThat(b.got).hasSize(count);
        Member c = new Member("늦게옴");
        assertThat(c.last("welcome").path("players")).anySatisfy(p -> {
            assertThat(p.path("id").asString()).isEqualTo(a.id);
            assertThat(p.path("st").asString()).isEqualTo("casino_playing");
        });
        island.receive(a.sessionId, mapper.valueToTree(Map.of("t", "status", "s", "")));
        assertThat(b.last("status").path("s").isNull()).isTrue();
    }

    @Test
    @DisplayName("다른 프로세스가 이름을 바꿔도 본인이 { t:name } 를 보내면 DB 이름으로 모두에게 알림 (배포 전환 중)")
    void selfReportedRenameUsesDatabaseName() throws Exception {
        Member a = new Member("옛이름"), b = new Member("친구");
        island.nicknames(id -> id.equals(a.principal.playerId()) ? "디비이름" : null);

        island.receive(a.sessionId, mapper.valueToTree(Map.of("t", "name", "name", "보낸이름")));

        assertThat(b.last("name").path("name").stringValue()).as("보낸 값이 아니라 DB 이름").isEqualTo("디비이름");
        assertThat(island.nameOf(a.principal.playerId())).isEqualTo("디비이름");
    }
}
