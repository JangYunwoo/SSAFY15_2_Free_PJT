package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.Test;
import org.springframework.web.socket.*;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import tools.jackson.databind.json.JsonMapper;

class BattleRealtimeServiceTest {
    static final class TimedRoom implements AutoCloseable {
        final JsonMapper mapper=new JsonMapper();
        final BattleService service=new BattleService(mock(BattleStore.class),mapper);
        final BattleMatch room=new BattleMatch(1_000,new Random(9));
        final UUID player=UUID.randomUUID();
        final List<String> messages=new CopyOnWriteArrayList<>();
        final BlockingQueue<String> received=new LinkedBlockingQueue<>();
        final CountDownLatch delivered;
        TimedRoom(int expectedMessages)throws Exception{
            delivered=new CountDownLatch(expectedMessages);
            service.rooms.put(room.id,room);service.membership.put(player,room.id);
            room.join(player,"cadence",mapper.readTree("{}"),null,System.currentTimeMillis());
            var socket=mock(WebSocketSession.class);when(socket.getId()).thenReturn("cadence");when(socket.isOpen()).thenReturn(true);
            doAnswer(call->{String text=((TextMessage)call.getArgument(0)).getPayload();messages.add(text);received.add(text);delivered.countDown();return null;}).when(socket).sendMessage(any());
            service.attach(room.id,new PlayerPrincipal(player,player,"cadence"),socket);room.lastBroadcast=1_000;
            assertThat(received.poll(3,TimeUnit.SECONDS)).isNotNull();
        }
        void tick(long now)throws InterruptedException{long before=room.lastBroadcast;service.tickAt(now);if(room.lastBroadcast!=before)assertThat(received.poll(3,TimeUnit.SECONDS)).isNotNull();}
        void await()throws InterruptedException{assertThat(delivered.await(3,TimeUnit.SECONDS)).isTrue();}
        List<tools.jackson.databind.JsonNode> states(){return messages.stream().map(mapper::readTree).filter(m->m.path("t").asText().equals("state")).toList();}
        public void close(){service.close();}
    }

    @Test void fiftyMillisecondSchedulerJitterDoesNotAccumulateSnapshotCadenceDrift()throws Exception{
        try(var f=new TimedRoom(11)){
            // Actual fixed-rate callbacks can arrive just before or after each nominal boundary.
            for(long now:new long[]{1049,1099,1150,1199,1251,1300,1349,1401,1450,1499,1550,1599,1650,1700,1749,1801,1851,1900,1950,2000})f.tick(now);
            f.await();var states=f.states();assertThat(states).hasSize(10);assertThat(f.room.lastBroadcast).isEqualTo(2000);
            var actual=states.stream().map(m->m.path("room").path("queueIn").asDouble()).toList();
            assertThat(actual).containsExactly(44.85,44.749,44.7,44.599,44.45,44.35,44.3,44.199,44.1,44.0);
        }
    }

    @Test void longSchedulerStallSendsOneFreshStateAndKeepsEventsWithoutACatchupBurst()throws Exception{
        try(var f=new TimedRoom(3)){
            f.room.member(f.player).events.add(BattleMatch.map("type","hit","damage",10));
            f.tick(10_550);assertThat(f.room.lastBroadcast).isEqualTo(10_500);
            f.tick(10_550);f.tick(10_551);f.tick(10_599);
            f.tick(10_600);f.await();var states=f.states();assertThat(states).hasSize(2);
            assertThat(states.getFirst().path("room").path("queueIn").asDouble()).isEqualTo(35.45);
            assertThat(states.getFirst().path("room").path("events").size()).isEqualTo(1);
            assertThat(states.getFirst().path("room").path("events").get(0).path("damage").asInt()).isEqualTo(10);
            assertThat(states.getLast().path("room").path("events").size()).isZero();
            assertThat(f.room.lastBroadcast).isEqualTo(10_600);
        }
    }

    @Test void lobbyChatIsValidatedAndBroadcastOnlyInsideTheRoom()throws Exception{
        var mapper=new JsonMapper();var service=new BattleService(mock(BattleStore.class),mapper);var room=new BattleMatch(System.currentTimeMillis(),new Random(4));service.rooms.put(room.id,room);
        var a=UUID.randomUUID();var b=UUID.randomUUID();room.join(a,"노비",mapper.readTree("{}"),null,System.currentTimeMillis());room.join(b,"지우",mapper.readTree("{}"),null,System.currentTimeMillis());service.membership.put(a,room.id);service.membership.put(b,room.id);
        var qa=new LinkedBlockingQueue<String>();var qb=new LinkedBlockingQueue<String>();
        WebSocketSession sa=mock(WebSocketSession.class),sb=mock(WebSocketSession.class);when(sa.getId()).thenReturn("chat-a");when(sb.getId()).thenReturn("chat-b");when(sa.isOpen()).thenReturn(true);when(sb.isOpen()).thenReturn(true);
        doAnswer(call->{qa.add(((TextMessage)call.getArgument(0)).getPayload());return null;}).when(sa).sendMessage(any());doAnswer(call->{qb.add(((TextMessage)call.getArgument(0)).getPayload());return null;}).when(sb).sendMessage(any());
        try{
            service.attach(room.id,new PlayerPrincipal(a,a,"노비"),sa);service.attach(room.id,new PlayerPrincipal(b,b,"지우"),sb);assertThat(qa.poll(3,TimeUnit.SECONDS)).isNotNull();assertThat(qb.poll(3,TimeUnit.SECONDS)).isNotNull();
            service.receive("chat-a",mapper.readTree("{\"t\":\"chat\",\"text\":\"  출발   준비!  \"}"));
            for(var queue:List.of(qa,qb)){var chat=mapper.readTree(queue.poll(3,TimeUnit.SECONDS));assertThat(chat.path("t").asText()).isEqualTo("chat");assertThat(chat.path("id").asText()).isEqualTo(a.toString());assertThat(chat.path("name").asText()).isEqualTo("노비");assertThat(chat.path("text").asText()).isEqualTo("출발 준비!");}
            service.receive("chat-a",mapper.readTree("{\"t\":\"chat\",\"text\":\"도배\"}"));assertThat(qa.poll(150,TimeUnit.MILLISECONDS)).isNull();assertThat(qb.poll(150,TimeUnit.MILLISECONDS)).isNull();
            service.receive("chat-a",mapper.valueToTree(BattleMatch.map("t","chat","text","가".repeat(81))));var denied=mapper.readTree(qa.poll(3,TimeUnit.SECONDS));assertThat(denied.path("t").asText()).isEqualTo("denied");assertThat(qb.poll(150,TimeUnit.MILLISECONDS)).isNull();
        }finally{service.close();}
    }

    @Test void slowChatModerationDoesNotHoldTheRoomLock()throws Exception{
        var mapper=new JsonMapper();var moderation=mock(BattleChatModeration.class);var entered=new CountDownLatch(1);var release=new CountDownLatch(1);
        when(moderation.moderate(any(),anyString(),anyString(),anyString(),anyString(),anyLong())).thenAnswer(call->{entered.countDown();release.await(3,TimeUnit.SECONDS);return new BattleChatModeration.Result(call.getArgument(4),null);});
        var service=new BattleService(mock(BattleStore.class),mapper,moderation,16,2_000);var room=new BattleMatch(System.currentTimeMillis(),new Random(7));service.rooms.put(room.id,room);var player=UUID.randomUUID();room.join(player,"노비",mapper.readTree("{}"),null,System.currentTimeMillis());service.membership.put(player,room.id);
        var socket=mock(WebSocketSession.class);when(socket.getId()).thenReturn("moderated");when(socket.isOpen()).thenReturn(true);
        try(var callers=Executors.newFixedThreadPool(2)){service.attach(room.id,new PlayerPrincipal(player,player,"노비"),socket);callers.submit(()->service.receive("moderated",mapper.readTree("{\"t\":\"chat\",\"text\":\"안녕\"}")));assertThat(entered.await(3,TimeUnit.SECONDS)).isTrue();assertThat(callers.submit(()->{synchronized(room){return room.phase;}}).get(1,TimeUnit.SECONDS)).isEqualTo("waiting");release.countDown();}
        finally{release.countDown();service.close();}
    }

    @Test void aSlowWelcomeCannotHoldTheRoomLockOrPreventTicksAndOtherPlayersStates() throws Exception {
        var mapper = new JsonMapper(); var service = new BattleService(mock(BattleStore.class), mapper);
        var room = new BattleMatch(System.currentTimeMillis(), new Random(9)); service.rooms.put(room.id, room);
        var slowId = UUID.randomUUID(); var healthyId = UUID.randomUUID();
        var art = mapper.readTree("{\"rifle\":{\"revision\":1,\"art\":{\"pixels64\":\"drawn-rifle\"}}}");
        room.join(slowId, "slow", art, null, System.currentTimeMillis());
        room.join(healthyId, "healthy", art, null, System.currentTimeMillis());
        // Isolate socket blocking from first-use terrain/Jackson class loading. The same one
        // second assertion still runs while the actual first network write is held by a latch.
        mapper.writeValueAsString(BattleMatch.map("t","welcome","room",room.view(slowId,System.currentTimeMillis(),true)));
        service.membership.put(slowId, room.id); service.membership.put(healthyId, room.id);
        var entered = new CountDownLatch(1); var release = new CountDownLatch(1); var healthyStates = new CountDownLatch(2);
        var slow = mock(WebSocketSession.class); var healthy = mock(WebSocketSession.class);
        when(slow.getId()).thenReturn("slow"); when(healthy.getId()).thenReturn("healthy");
        when(slow.isOpen()).thenReturn(true); when(healthy.isOpen()).thenReturn(true);
        doAnswer(call -> {
            assertThat(Thread.holdsLock(room)).isFalse(); entered.countDown(); release.await(3, TimeUnit.SECONDS); return null;
        }).when(slow).sendMessage(any());
        var texts = new CopyOnWriteArrayList<String>();
        doAnswer(call -> {
            assertThat(Thread.holdsLock(room)).isFalse(); texts.add(((TextMessage) call.getArgument(0)).getPayload()); healthyStates.countDown(); return null;
        }).when(healthy).sendMessage(any());
        try (var callers = Executors.newSingleThreadExecutor()) {
            callers.submit(() -> service.attach(room.id, new PlayerPrincipal(slowId, slowId, "slow"), slow)).get(1, TimeUnit.SECONDS);
            assertThat(entered.await(3, TimeUnit.SECONDS)).isTrue();
            callers.submit(() -> service.attach(room.id, new PlayerPrincipal(healthyId, healthyId, "healthy"), healthy)).get(1, TimeUnit.SECONDS);
            callers.submit(service::tick).get(1, TimeUnit.SECONDS);
            assertThat(healthyStates.await(3, TimeUnit.SECONDS)).isTrue();
            assertThat(mapper.readTree(texts.getFirst()).path("t").asText()).isEqualTo("welcome");
            assertThat(texts.getFirst()).contains("drawn-rifle");
            assertThat(mapper.readTree(texts.getLast()).path("t").asText()).isEqualTo("state");
        } finally { release.countDown(); service.close(); }
    }
}
