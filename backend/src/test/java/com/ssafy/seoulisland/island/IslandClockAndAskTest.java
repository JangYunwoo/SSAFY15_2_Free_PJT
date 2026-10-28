package com.ssafy.seoulisland.island;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.never;
import static org.mockito.ArgumentMatchers.eq;
import static org.awaitility.Awaitility.await;

import java.time.Duration;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.stream.Stream;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.AfterEach;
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
    PropertyVisits visits;
    int seq;

    @AfterEach
    void stop() { island.stopSender(); }

    private com.ssafy.seoulisland.admin.report.AutomaticChatReportService moderation(double probability) {
        LayaChatModerator moderator = mock(LayaChatModerator.class);
        when(moderator.enabled()).thenReturn(true);
        when(moderator.classify(any())).thenReturn(new LayaChatModerator.Decision(probability >= 0.9, probability));
        var reports = mock(com.ssafy.seoulisland.admin.report.AutomaticChatReportService.class);
        island.moderation(moderator, reports);
        return reports;
    }

    @Test
    void 욕설은_모두에게_검열되고_원문은_자동신고와_증거에만_남는다() throws Exception {
        var reports = moderation(0.99);
        Member author = new Member(0, 0);
        Member reader = new Member(1, 0);
        island.receive(author.sessionId, mapper.valueToTree(Map.of("t", "chat", "text", "욕설 원문")));
        await().atMost(Duration.ofSeconds(3)).untilAsserted(() -> {
            assertThat(author.of("chat")).hasSize(1);
            assertThat(reader.of("chat")).hasSize(1);
        });
        assertThat(author.of("chat").getFirst().path("text").asString()).isEqualTo(LayaChatModerator.CENSORED);
        assertThat(reader.of("chat").getFirst().path("text").asString()).isEqualTo(LayaChatModerator.CENSORED);
        var evidence = org.mockito.ArgumentCaptor.forClass(IslandChatLog.Line.class);
        verify(reports).report(any(), evidence.capture(), eq(new LayaChatModerator.Decision(true, 0.99)));
        assertThat(evidence.getValue().text()).isEqualTo("욕설 원문");
        assertThat(evidence.getValue().playerId()).isEqualTo(author.me.playerId());
        assertThat(chatLog.of(author.me.playerId(), System.currentTimeMillis())).extracting(IslandChatLog.Line::text)
                .containsExactly("욕설 원문");
        Member later = new Member(2, 0);
        assertThat(later.of("welcome").getFirst().path("chat").toString())
                .contains(LayaChatModerator.CENSORED).doesNotContain("욕설 원문");
    }

    @Test
    void 정상_채팅은_그대로_전달하고_신고하지_않는다() throws Exception {
        var reports = moderation(0.1);
        Member author = new Member(0, 0);
        island.receive(author.sessionId, mapper.valueToTree(Map.of("t", "chat", "text", "안녕하세요")));
        await().atMost(Duration.ofSeconds(3)).untilAsserted(() -> assertThat(author.of("chat")).hasSize(1));
        assertThat(author.of("chat").getFirst().path("text").asString()).isEqualTo("안녕하세요");
        verify(reports, never()).report(any(), any(), any());
    }

    @Test
    void 집안_욕설은_같은_집_주민에게만_검열되어_전달된다() throws Exception {
        var reports = moderation(0.99);
        Member author = new Member(0, 0);
        Member housemate = new Member(1, 0);
        Member outside = new Member(2, 0);
        UUID space = UUID.randomUUID();
        when(visits.present(author.me.playerId(), space)).thenReturn(true);
        when(visits.present(housemate.me.playerId(), space)).thenReturn(true);
        for (Member member : List.of(author, housemate)) {
            island.receive(member.sessionId, mapper.valueToTree(Map.of("t", "move", "pl", "space:" + space, "x", 0, "z", 0)));
        }
        island.receive(author.sessionId, mapper.valueToTree(Map.of("t", "chat", "text", "집안 욕설")));
        await().atMost(Duration.ofSeconds(3)).untilAsserted(() -> assertThat(housemate.of("chat")).hasSize(1));
        assertThat(housemate.of("chat").getFirst().path("text").asString()).isEqualTo(LayaChatModerator.CENSORED);
        assertThat(outside.of("chat")).isEmpty();
        Member later = new Member(3, 0);
        assertThat(later.of("welcome").getFirst().path("chat").toString()).doesNotContain("집안 욕설", LayaChatModerator.CENSORED);
        verify(reports).report(any(), any(), any());
    }

    @Test
    void 신고_저장_실패시에도_욕설_원문을_전달하지_않는다() throws Exception {
        var reports = moderation(0.99);
        org.mockito.Mockito.doThrow(new IllegalStateException("database unavailable"))
                .when(reports).report(any(), any(), any());
        Member author = new Member(0, 0);
        Member reader = new Member(1, 0);
        island.receive(author.sessionId, mapper.valueToTree(Map.of("t", "chat", "text", "욕설 원문")));
        await().atMost(Duration.ofSeconds(3)).untilAsserted(() -> assertThat(author.of("muted")).hasSize(1));
        assertThat(reader.of("chat")).isEmpty();
        assertThat(author.of("chat")).isEmpty();
    }

    @Test
    void 모델_장애는_원문을_노출하거나_허위신고하지_않는다() throws Exception {
        var reports = moderation(0.1);
        LayaChatModerator broken = mock(LayaChatModerator.class);
        when(broken.enabled()).thenReturn(true);
        when(broken.classify(any())).thenThrow(new IllegalStateException("unavailable"));
        island.moderation(broken, reports);
        Member author = new Member(0, 0);
        Member reader = new Member(1, 0);
        island.receive(author.sessionId, mapper.valueToTree(Map.of("t", "chat", "text", "원문")));
        await().atMost(Duration.ofSeconds(3)).untilAsserted(() -> assertThat(author.of("muted")).hasSize(1));
        assertThat(reader.of("chat")).isEmpty();
        assertThat(author.of("chat")).isEmpty();
        verify(reports, never()).report(any(), any(), any());
    }

    @Test
    void 판정_중에도_다른_주민의_시계_응답이_멈추지_않고_장소_이동_뒤에는_전달하지_않는다() throws Exception {
        var reports = moderation(0.1);
        var started = new java.util.concurrent.CountDownLatch(1);
        var release = new java.util.concurrent.CountDownLatch(1);
        LayaChatModerator slow = mock(LayaChatModerator.class);
        when(slow.enabled()).thenReturn(true);
        when(slow.classify(any())).thenAnswer(i -> {
            started.countDown();
            release.await(3, java.util.concurrent.TimeUnit.SECONDS);
            return new LayaChatModerator.Decision(true, 0.99);
        });
        island.moderation(slow, reports);
        Member author = new Member(0, 0);
        Member reader = new Member(1, 0);
        island.receive(author.sessionId, mapper.valueToTree(Map.of("t", "chat", "text", "늦은 메시지")));
        assertThat(started.await(2, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
        try {
            island.receive(reader.sessionId, mapper.valueToTree(Map.of("t", "clk", "c", 1)));
            assertThat(reader.of("clk")).hasSize(1);
            island.receive(author.sessionId, mapper.valueToTree(Map.of("t", "move", "pl", "shop:store", "x", 0, "z", 0)));
        } finally { release.countDown(); }
        await().atMost(Duration.ofSeconds(3)).untilAsserted(() -> verify(reports).report(any(), any(), any()));
        await().during(Duration.ofMillis(200)).atMost(Duration.ofSeconds(3))
                .untilAsserted(() -> assertThat(reader.of("chat")).isEmpty());
    }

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
        visits = mock(PropertyVisits.class);
        island = new Island(mapper, 50, mock(IslandVehicles.class), mock(ObjectStorage.class), mock(StorageProperties.class),
                mock(ObjectProvider.class), visits, mock(DrawnVehicleService.class),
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
