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

/** 섬 채팅 도배 막기: 같은 말 반복 거절 안내는 보낸 사람에게만, 다른 주민에게는 아무것도 가지 않는다 */
class IslandChatSpamTest {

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

    private void say(Member who, String text) throws Exception {
        island.receive(who.sessionId, mapper.valueToTree(Map.of("t", "chat", "text", text)));
        Thread.sleep(520); // 0.5초 간격 규칙 넘기기
    }

    private long count(Member who, String type) {
        return who.got.stream().filter(m -> type.equals(m.path("t").stringValue())).count();
    }

    @Test
    @DisplayName("같은 말 세 번째 연속은 거절되고 안내는 보낸 사람에게만 간다")
    void repeatedMessageRejectedOnlyForSender() throws Exception {
        Member a = new Member("도배러"), b = new Member("이웃");
        say(a, "돈 주세요");
        say(a, "돈주세요!");
        say(a, "돈 주세요");
        assertThat(count(b, "chat")).isEqualTo(2);
        assertThat(a.last("muted").path("message").stringValue()).isEqualTo(ChatSpamGuard.REPEAT_MESSAGE);
        assertThat(b.last("muted")).as("다른 주민에게 거절 안내 없음").isNull();
        say(a, "고마워요");
        assertThat(count(b, "chat")).as("다른 말은 다시 된다").isEqualTo(3);
    }

    @Test
    @DisplayName("빠른 연속은 환경 변수 기준으로 막고, 정상 대화(다른 말)는 통과한다")
    void burstBlockedWithConfiguredLimit() throws Exception {
        island.chatSpam(3, 3, Duration.ofSeconds(10), Duration.ofSeconds(10), Duration.ofSeconds(30));
        Member a = new Member("수다쟁이"), b = new Member("이웃");
        say(a, "하나");
        say(a, "둘");
        say(a, "셋");
        assertThat(count(b, "chat")).isEqualTo(3);
        say(a, "넷");
        assertThat(count(b, "chat")).isEqualTo(3);
        assertThat(a.last("muted").path("message").stringValue()).contains("초 뒤에");
        assertThat(b.last("muted")).isNull();
    }
}
