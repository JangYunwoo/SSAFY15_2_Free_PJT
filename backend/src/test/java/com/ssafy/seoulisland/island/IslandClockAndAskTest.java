package com.ssafy.seoulisland.island;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.time.Duration;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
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

/**
 * 실시간 동기화 S4 · S5 (docs/designs/realtime-sync.md B2 · B3): 시계 맞추기 { t:clk } 응답,
 * 플레이어가 NPC 에게 한 말 { t:npc, ask } 은 일반 채팅과 같은 검열(IslandChatGate) · 신고 기록을 거쳐 나간다.
 */
class IslandClockAndAskTest {

    final JsonMapper mapper = JsonMapper.builder().build();
    final Set<UUID> muted = new HashSet<>();
    final IslandChatLog chatLog = new IslandChatLog();
    Island island;
    int seq;

    final class Member {
        final String sessionId = "s" + (seq++);
        final PlayerPrincipal me = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "m" + sessionId);
        final List<JsonNode> got = new CopyOnWriteArrayList<>();
        String id;

        Member(double x, double z) throws Exception {
            WebSocketSession s = mock(WebSocketSession.class);
            when(s.getId()).thenReturn(sessionId);
            when(s.isOpen()).thenReturn(true);
            when(s.getPrincipal()).thenReturn(UsernamePasswordAuthenticationToken.authenticated(me, null, List.of()));
            doAnswer(i -> {
                if (i.getArgument(0) instanceof TextMessage t) {
                    got.add(mapper.readTree(t.getPayload()));
                }
                return null;
            }).when(s).sendMessage(any());
            island.connect(s);
            island.receive(sessionId, mapper.valueToTree(Map.of("t", "hello", "look", Map.of(), "x", x, "z", z, "pl", "world")));
            id = got.stream().filter(m -> "welcome".equals(m.path("t").stringValue())).findFirst().orElseThrow().path("you").stringValue();
        }

        List<JsonNode> of(String type) {
            return got.stream().filter(m -> type.equals(m.path("t").stringValue())).toList();
        }
    }

    @SuppressWarnings("unchecked")
    @BeforeEach
    void setUp() {
        ObjectProvider<IslandEntryGate> gates = mock(ObjectProvider.class);
        when(gates.orderedStream()).thenAnswer(i -> Stream.empty());
        IslandChatGate mute = playerId -> muted.contains(playerId) ? "채팅 금지" : null;
        ObjectProvider<IslandChatGate> chatGates = mock(ObjectProvider.class);
        when(chatGates.orderedStream()).thenAnswer(i -> Stream.of(mute));
        island = new Island(mapper, 50, mock(IslandVehicles.class), mock(ObjectStorage.class), mock(StorageProperties.class),
                mock(ObjectProvider.class), mock(PropertyVisits.class), mock(DrawnVehicleService.class), mock(ObjectProvider.class),
                mock(ObjectProvider.class), gates, chatGates, mock(FriendCheck.class));
        island.sendWith(new IslandInterestTest.Direct());
        island.interest(true, 80, 200, Duration.ofSeconds(5));
        island.chatLog(chatLog);
    }

    @Test
    @DisplayName("{ t:clk, c } → 보낸 사람에게만 { t:clk, c 그대로, now 서버 ms }")
    void 시계_응답() throws Exception {
        Member a = new Member(0, 0);
        Member b = new Member(1, 0);
        long before = System.currentTimeMillis();
        island.receive(a.sessionId, mapper.valueToTree(Map.of("t", "clk", "c", 1234567L)));
        List<JsonNode> clk = a.of("clk");
        assertThat(clk).hasSize(1);
        assertThat(clk.get(0).path("c").asLong()).isEqualTo(1234567L);
        assertThat(clk.get(0).path("now").asLong()).isBetween(before, System.currentTimeMillis());
        assertThat(b.of("clk")).as("다른 사람은 안 받음").isEmpty();
        island.receive(a.sessionId, mapper.valueToTree(Map.of("t", "clk", "c", "x")));
        assertThat(a.of("clk")).as("c 가 숫자가 아니면 무시").hasSize(1);
    }

    @Test
    @DisplayName("NPC 에게 한 말: 섬 모두에게 { t:npc, code, from, ask } · 신고 기록에 남음 · 채팅 금지면 안 나감 · 동행 중이면 일행에게만")
    void NPC에게_한_말() throws Exception {
        Member talker = new Member(0, 0);
        Member near = new Member(3, 0);
        Member other = new Member(5, 0);

        assertThat(island.npcAsk(talker.me.playerId(), "rangi", "안녕 랑이!", null)).isTrue();
        JsonNode ask = near.of("npc").getLast();
        assertThat(ask.path("code").stringValue()).isEqualTo("rangi");
        assertThat(ask.path("from").stringValue()).isEqualTo(talker.id);
        assertThat(ask.path("ask").stringValue()).isEqualTo("안녕 랑이!");
        assertThat(other.of("npc")).hasSize(1);
        assertThat(chatLog.of(talker.me.playerId(), System.currentTimeMillis()))
                .as("일반 채팅처럼 신고 증거로 남음").extracting(IslandChatLog.Line::text).containsExactly("안녕 랑이!");

        muted.add(talker.me.playerId());
        assertThat(island.npcAsk(talker.me.playerId(), "rangi", "욕설", null)).as("채팅 금지 제재면 막힘").isFalse();
        assertThat(near.of("npc")).hasSize(1);
        assertThat(chatLog.of(talker.me.playerId(), System.currentTimeMillis())).hasSize(1);
        muted.clear();

        assertThat(island.npcAsk(talker.me.playerId(), "rangi", "같이 가자", Set.of(talker.me.playerId(), near.me.playerId()))).isTrue();
        assertThat(near.of("npc")).hasSize(2);
        assertThat(other.of("npc")).as("동행 중이면 일행에게만").hasSize(1);

        assertThat(island.npcAsk(UUID.randomUUID(), "rangi", "누구?", null)).as("섬에 없으면 안 나감").isFalse();
    }
}
