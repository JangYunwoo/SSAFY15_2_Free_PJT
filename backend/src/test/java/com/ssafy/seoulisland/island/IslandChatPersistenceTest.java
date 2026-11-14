package com.ssafy.seoulisland.island;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.junit.jupiter.api.Assertions.assertTimeoutPreemptively;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

import com.ssafy.seoulisland.admin.report.AutomaticChatReportService;
import com.ssafy.seoulisland.drawnvehicle.DrawnVehicleService;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.property.PropertyVisits;
import com.ssafy.seoulisland.storage.ObjectStorage;
import com.ssafy.seoulisland.storage.StorageProperties;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.stream.IntStream;
import java.util.stream.Stream;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

class IslandChatPersistenceTest {
    final JsonMapper mapper = JsonMapper.builder().build();
    final List<Island> islands = new ArrayList<>();
    final PropertyVisits visits = mock(PropertyVisits.class);
    Island island;
    IslandChatHistory history;
    int sessions;

    @SuppressWarnings("unchecked")
    static Island createIsland(PropertyVisits visits, IslandChatGate... gates) {
        ObjectProvider<IslandEntryGate> entry = mock(ObjectProvider.class);
        when(entry.orderedStream()).thenAnswer(i -> Stream.empty());
        ObjectProvider<IslandChatGate> chat = mock(ObjectProvider.class);
        when(chat.orderedStream()).thenAnswer(i -> java.util.Arrays.stream(gates));
        Island result = new Island(JsonMapper.builder().build(), 500, mock(IslandVehicles.class), mock(ObjectStorage.class),
                mock(StorageProperties.class), mock(ObjectProvider.class), visits, mock(DrawnVehicleService.class),
                mock(ObjectProvider.class), entry, chat, mock(FriendCheck.class));
        result.sendWith(new IslandInterestTest.Direct());
        return result;
    }

    @Configuration
    @Import(IslandChatHistoryTest.Config.class)
    static class ProductionWiring {
        @Bean static org.springframework.core.convert.ConversionService conversionService() {
            return org.springframework.boot.convert.ApplicationConversionService.getSharedInstance();
        }
        @Bean AutomaticChatReportService reports() { return mock(AutomaticChatReportService.class); }
        @Bean Island island() { return createIsland(mock(PropertyVisits.class)); }
    }

    @BeforeEach void setUp() {
        island = createIsland(visits);
        islands.add(island);
        history = mock(IslandChatHistory.class);
        when(history.latestPublic(100)).thenReturn(List.of());
        island.chatHistory(history);
    }

    @AfterEach void stop() { islands.forEach(Island::stopSender); }

    final class Member {
        final String session = "chat-history-" + sessions++;
        final PlayerPrincipal me = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "주민" + sessions);
        final List<JsonNode> got = new CopyOnWriteArrayList<>();
        final Island home;
        final String publicId;

        Member(Island home) throws Exception {
            this.home = home;
            WebSocketSession socket = mock(WebSocketSession.class);
            when(socket.getId()).thenReturn(session);
            when(socket.isOpen()).thenReturn(true);
            when(socket.getPrincipal()).thenReturn(UsernamePasswordAuthenticationToken.authenticated(me, null, List.of()));
            doAnswer(call -> {
                if (call.getArgument(0) instanceof TextMessage text) got.add(mapper.readTree(text.getPayload()));
                return null;
            }).when(socket).sendMessage(any());
            home.connect(socket);
            home.receive(session, mapper.valueToTree(Map.of("t", "hello", "look", Map.of(), "pl", "world", "x", 0, "z", 0)));
            publicId = of("welcome").getFirst().path("you").asString();
        }
        List<JsonNode> of(String type) { return got.stream().filter(node -> type.equals(node.path("t").asString())).toList(); }
        void say(String text) { home.receive(session, mapper.valueToTree(Map.of("t", "chat", "text", text))); }
        void move(String place) { home.receive(session, mapper.valueToTree(Map.of("t", "move", "pl", place, "x", 0, "z", 0))); }
    }

    @Test void springWiresDurableStoreAndNewIslandHydratesLatestHundredWithoutWelcomeQueries() throws Exception {
        try (var context = new AnnotationConfigApplicationContext(ProductionWiring.class)) {
            Island wired = context.getBean(Island.class);
            wired.singleWriter(false);
            IslandChatHistory store = context.getBean(IslandChatHistory.class);
            Member author = new Member(wired);
            author.say("영구 대화");
            await().atMost(Duration.ofSeconds(3)).untilAsserted(() -> assertThat(store.latestPublic(30)).hasSize(1));
            assertThat(store.latestPublic(30).getFirst().text()).isEqualTo("영구 대화");
            for (int i = 0; i < 105; i++) {
                store.append(new IslandChatHistory.Message(UUID.randomUUID(), author.me.playerId(), author.publicId,
                        "당시 이름", "world", "line" + i, Instant.now()));
                store.append(new IslandChatHistory.Message(UUID.randomUUID(), author.me.playerId(), author.publicId,
                        "당시 이름", "space:" + UUID.randomUUID(), "집 대화", Instant.now()));
            }
            Island restarted = createIsland(visits);
            islands.add(restarted);
            IslandChatHistory restartedStore = spy(new IslandChatHistory(context.getBean(org.springframework.jdbc.core.simple.JdbcClient.class)));
            restarted.chatHistory(restartedStore);
            Member late = new Member(restarted);
            List<String> texts = new ArrayList<>();
            late.of("welcome").getFirst().path("chat").forEach(node -> texts.add(node.path("text").asString()));
            assertThat(texts).containsExactly(IntStream.range(5, 105).mapToObj(i -> "line" + i).toArray(String[]::new));
            verify(restartedStore, times(1)).latestPublic(100);
        }
    }

    @Test void slowStoreDoesNotBlockIslandAndPublishesCapturedIdentityOnlyAfterCommit() throws Exception {
        Member author = new Member(island);
        Member reader = new Member(island);
        CountDownLatch started = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        doAnswer(call -> {
            assertThat(Thread.holdsLock(island)).isFalse();
            started.countDown();
            release.await(5, TimeUnit.SECONDS);
            return null;
        }).when(history).append(any());
        author.say("저장 후 전달");
        assertThat(started.await(1, TimeUnit.SECONDS)).isTrue();
        try {
            assertThat(reader.of("chat")).isEmpty();
            assertTimeoutPreemptively(Duration.ofSeconds(1), () -> {
                author.move("shop:cafe");
                island.renamed(author.me.playerId(), "바뀐 이름");
                island.tick();
                island.receive(reader.session, mapper.valueToTree(Map.of("t", "clk", "c", 1)));
                new Member(island);
            });
        } finally { release.countDown(); }
        await().atMost(Duration.ofSeconds(3)).untilAsserted(() -> assertThat(reader.of("chat")).hasSize(1));
        JsonNode received = reader.of("chat").getFirst();
        assertThat(received.path("id").asString()).isEqualTo(author.publicId);
        assertThat(received.path("name").asString()).isEqualTo(author.me.nickname());
        assertThat(received.path("messageId").asString()).isNotEmpty();
        var draft = org.mockito.ArgumentCaptor.forClass(IslandChatHistory.Message.class);
        verify(history).append(draft.capture());
        assertThat(draft.getValue().place()).isEqualTo("world");
    }

    @Test void failedStoreMutesAuthorAndDoesNotPublishOrRemember() throws Exception {
        Member author = new Member(island);
        Member reader = new Member(island);
        doThrow(new IllegalStateException("offline")).when(history).append(any());
        author.say("실패한 대화");
        await().atMost(Duration.ofSeconds(3)).untilAsserted(() -> assertThat(author.of("muted")).hasSize(1));
        assertThat(reader.of("chat")).isEmpty();
        assertThat(new Member(island).of("welcome").getFirst().path("chat").isEmpty()).isTrue();
    }

    @Test void slowPermissionGateRunsOutsideMonitorAndDeniesNormalAndAbusiveChat() throws Exception {
        CountDownLatch started = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        island = createIsland(visits, player -> {
            assertThat(Thread.holdsLock(island)).isFalse();
            started.countDown();
            try { release.await(5, TimeUnit.SECONDS); }
            catch (InterruptedException interrupted) { Thread.currentThread().interrupt(); }
            return "채팅 금지";
        });
        islands.add(island);
        island.chatHistory(history);
        var reports = mock(AutomaticChatReportService.class);
        island.moderation(reports);
        Member normal = new Member(island);
        Member abusive = new Member(island);
        normal.say("차단할 대화");
        assertThat(started.await(1, TimeUnit.SECONDS)).isTrue();
        try {
            assertTimeoutPreemptively(Duration.ofSeconds(1), island::tick);
            abusive.say("ㅅ1ㅂ");
        } finally { release.countDown(); }
        await().atMost(Duration.ofSeconds(3)).untilAsserted(() -> {
            assertThat(normal.of("muted")).hasSize(1);
            assertThat(abusive.of("muted")).hasSize(1);
        });
        assertThat(normal.of("muted").getFirst().path("message").asString()).isEqualTo("채팅 금지");
        verify(history, never()).append(any());
        verifyNoInteractions(reports);
    }

    @Test void privateChatStaysInCapturedPlaceAndRechecksRecipientPermissionOutsideMonitor() throws Exception {
        Member author = new Member(island);
        Member allowed = new Member(island);
        Member revoked = new Member(island);
        Member outside = new Member(island);
        UUID space = UUID.randomUUID();
        when(visits.present(any(), any())).thenReturn(true);
        for (Member who : List.of(author, allowed, revoked)) who.move("space:" + space);
        CountDownLatch started = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        doAnswer(call -> { started.countDown(); release.await(60, TimeUnit.SECONDS); return null; }).when(history).append(any());
        author.say("집에서 한 말");
        assertThat(started.await(1, TimeUnit.SECONDS)).isTrue();
        author.move("world");
        when(visits.present(revoked.me.playerId(), space)).thenReturn(false);
        try {
            doAnswer(call -> {
                assertThat(Thread.holdsLock(island)).isFalse();
                return true;
            }).when(visits).present(allowed.me.playerId(), space);
        } finally { release.countDown(); }
        await().atMost(Duration.ofSeconds(3)).untilAsserted(() -> assertThat(allowed.of("chat")).hasSize(1));
        assertThat(author.of("chat")).isEmpty();
        assertThat(revoked.of("chat")).isEmpty();
        assertThat(outside.of("chat")).isEmpty();
        assertThat(new Member(island).of("welcome").getFirst().path("chat").isEmpty()).isTrue();
        var draft = org.mockito.ArgumentCaptor.forClass(IslandChatHistory.Message.class);
        verify(history).append(draft.capture());
        assertThat(draft.getValue().place()).isEqualTo("space:" + space);
    }

    @Test void fishShowcaseInsideHomeReachesOnlyResidentsOfThatHome() throws Exception {
        Member owner = new Member(island), guest = new Member(island), otherHome = new Member(island), outside = new Member(island);
        UUID space = UUID.randomUUID(), elsewhere = UUID.randomUUID();
        when(visits.present(any(), any())).thenReturn(true);
        owner.move("space:" + space);
        guest.move("space:" + space);
        otherHome.move("space:" + elsewhere);
        var fish = Map.<String, Object>of("speciesCode", "MINNOW", "name", "피라미", "lengthCm", 42);
        await().atMost(Duration.ofSeconds(3)).untilAsserted(() -> {
            try { island.showFish(owner.me.playerId(), fish); } catch (com.ssafy.seoulisland.mvp.ApiProblem busy) { /* 아직 집에 들어가는 중 · 1.5초 간격 */ }
            assertThat(guest.of("fish-showcase")).isNotEmpty();
        });
        assertThat(guest.of("fish-showcase").getFirst().path("fish").path("lengthCm").asInt()).isEqualTo(42);
        assertThat(owner.of("fish-showcase")).isEmpty();
        assertThat(otherHome.of("fish-showcase")).as("다른 집 안 주민").isEmpty();
        assertThat(outside.of("fish-showcase")).as("집 밖 섬 주민 (같은 x, z 라도)").isEmpty();
    }

    @Test void fishShowcaseInSoloHomeIsAllowedButSentToNobody() throws Exception {
        Member owner = new Member(island), outside = new Member(island);
        owner.move("shop:home");
        await().atMost(Duration.ofSeconds(3)).untilAsserted(() ->
                island.showFish(owner.me.playerId(), Map.of("speciesCode", "MINNOW", "name", "피라미", "lengthCm", 42)));
        assertThat(outside.of("fish-showcase")).isEmpty();
        assertThat(owner.of("fish-showcase")).isEmpty();
    }

    @Test void deniedPrivateAuthorIsNotArchived() throws Exception {
        Member author = new Member(island);
        UUID space = UUID.randomUUID();
        when(visits.present(author.me.playerId(), space)).thenReturn(true);
        author.move("space:" + space);
        when(visits.present(author.me.playerId(), space)).thenReturn(false);
        author.say("권한 없는 대화");
        await().atMost(Duration.ofSeconds(3)).untilAsserted(() -> assertThat(author.of("muted")).hasSize(1));
        verify(history, never()).append(any());
    }

    @Test void profanityArchivesOnlyCensoredTextAndNpcQuestionsNeverEnterHistory() throws Exception {
        AutomaticChatReportService reports = mock(AutomaticChatReportService.class);
        island.moderation(reports);
        Member author = new Member(island);
        assertThat(island.npcAsk(author.me.playerId(), "rangi", "주민 질문", null)).isTrue();
        verify(history, never()).append(any());
        author.say("ㅅ1ㅂ 원문");
        await().atMost(Duration.ofSeconds(3)).untilAsserted(() -> assertThat(author.of("chat")).hasSize(1));
        var draft = org.mockito.ArgumentCaptor.forClass(IslandChatHistory.Message.class);
        verify(history).append(draft.capture());
        assertThat(draft.getValue().text()).isEqualTo("** 원문");
        verify(reports).report(any(), any(), eq("** 원문"));
    }

    @Test void fullPersistenceQueueRejectsWithoutPublishingRejectedMessage() throws Exception {
        CountDownLatch started = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        doAnswer(call -> { started.countDown(); release.await(60, TimeUnit.SECONDS); return null; }).when(history).append(any());
        Member first = new Member(island);
        first.say("첫 대화");
        assertThat(started.await(1, TimeUnit.SECONDS)).isTrue();
        try {
            for (int i = 0; i < 100; i++) new Member(island).say("대기" + i);
            Member rejected = new Member(island);
            rejected.say("거절 대화");
            assertThat(rejected.of("muted")).hasSize(1);
            assertThat(rejected.of("chat")).isEmpty();
        } finally { release.countDown(); }
        await().atMost(Duration.ofSeconds(30)).untilAsserted(() -> verify(history, times(101)).append(any()));
        assertThat(new Member(island).of("welcome").getFirst().path("chat").toString()).doesNotContain("거절 대화");
    }
    @Test void targetedConversationDoesNotReachRevokedSpaceGuest() throws Exception {
        Member user=new Member(island),agent=new Member(island),revoked=new Member(island);
        UUID space=UUID.randomUUID();
        when(visits.present(any(),eq(space))).thenReturn(true);
        for(Member m:List.of(user,agent,revoked))island.receive(m.session,mapper.valueToTree(Map.of("t","move","pl","space:"+space,"x",0,"z",0)));
        when(visits.present(revoked.me.playerId(),space)).thenReturn(false);
        var residents=island.conversationResidents();
        var from=residents.stream().filter(r -> r.playerId().equals(user.me.playerId())).findFirst().orElseThrow();
        var to=residents.stream().filter(r -> r.playerId().equals(agent.me.playerId())).findFirst().orElseThrow();
        assertThat(island.conversationExchange(from,to,UUID.randomUUID(),"안녕","반가워요")).isTrue();
        assertThat(user.of("agent-chat")).hasSize(2);assertThat(agent.of("agent-chat")).hasSize(2);assertThat(revoked.of("agent-chat")).isEmpty();
    }
    @Test void conversationMessageIdsAreNamespacedAcrossUsersAndReplySides() throws Exception {
        Member one=new Member(island),two=new Member(island),agent=new Member(island);
        var residents=island.conversationResidents();
        var first=residents.stream().filter(r -> r.playerId().equals(one.me.playerId())).findFirst().orElseThrow();
        var second=residents.stream().filter(r -> r.playerId().equals(two.me.playerId())).findFirst().orElseThrow();
        var target=residents.stream().filter(r -> r.playerId().equals(agent.me.playerId())).findFirst().orElseThrow();
        UUID sameRequest=UUID.randomUUID();
        assertThat(island.conversationExchange(first,target,sameRequest,"hello","hi")).isTrue();
        assertThat(island.conversationExchange(second,target,sameRequest,"hello","hi")).isTrue();
        assertThat(island.conversationExchange(first,target,sameRequest,"a new session","hi again")).isTrue();
        assertThat(agent.of("agent-chat").stream().map(m -> m.path("messageId").asString()).distinct()).hasSize(6);
    }
}
