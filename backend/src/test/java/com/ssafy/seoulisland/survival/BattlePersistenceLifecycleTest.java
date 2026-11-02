package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import java.util.function.BooleanSupplier;
import org.junit.jupiter.api.Test;
import org.springframework.web.socket.*;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

class BattlePersistenceLifecycleTest {
    final JsonMapper mapper=new JsonMapper();
    BattleMatch lobby(BattleService service){
        BattleMatch r=new BattleMatch(1_000,new Random(9));r.lobbyMode="custom";
        for(int i=0;i<4;i++){
            UUID id=UUID.randomUUID();r.join(id,"p"+i,mapper.readTree("{}"),null,1_000);r.attach(id,"s"+i,1_000);r.ready(id,true);service.membership.put(id,r.id);
        }
        service.rooms.put(r.id,r);return r;
    }
    static void await(BooleanSupplier condition)throws Exception{
        long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
        while(!condition.getAsBoolean()&&System.nanoTime()<deadline)Thread.sleep(1);
        assertThat(condition.getAsBoolean()).isTrue();
    }
    static void activate(BattleService service,CompletableFuture<Void> start,long now)throws Exception{
        await(()->{service.tickAt(now);return start.isDone();});start.get(1,TimeUnit.SECONDS);
    }
    WebSocketSession socket(String id,BlockingQueue<JsonNode> messages)throws Exception{
        WebSocketSession socket=mock(WebSocketSession.class);when(socket.getId()).thenReturn(id);when(socket.isOpen()).thenReturn(true);
        doAnswer(call->{messages.add(mapper.readTree(((TextMessage)call.getArgument(0)).getPayload()));return null;}).when(socket).sendMessage(any());return socket;
    }
    @Test void blockedBankLookupCannotPublishOrJoinARoomRemovedByQueueCleanup()throws Exception{
        for(boolean existingEmptyRoom:new boolean[]{false,true}){
            BattleStore store=mock(BattleStore.class);BattleService service=new BattleService(store,mapper);long now=System.currentTimeMillis();
            BattleMatch empty=new BattleMatch(now,new Random(9));if(existingEmptyRoom)service.rooms.put(empty.id,empty);
            UUID id=UUID.randomUUID();var player=new PlayerPrincipal(id,id,"queued");CountDownLatch entered=new CountDownLatch(1),release=new CountDownLatch(1);
            when(store.bank(id)).thenAnswer(call->{assertThat(Thread.holdsLock(empty)).isFalse();entered.countDown();release.await();return mapper.readTree("{}");});
            ExecutorService caller=Executors.newSingleThreadExecutor();
            try{
                Future<Object> joined=caller.submit(()->service.queue(player,null));assertThat(entered.await(2,TimeUnit.SECONDS)).isTrue();
                service.tickAt(now+50);assertThat(service.rooms).isEmpty();release.countDown();
                UUID returned=UUID.fromString(mapper.valueToTree(joined.get(2,TimeUnit.SECONDS)).path("id").asText());
                assertThat(service.rooms).containsKey(returned);assertThat(service.room(returned).players).containsKey(id);assertThat(service.membership).containsEntry(id,returned);
                if(existingEmptyRoom)assertThat(returned).isNotEqualTo(empty.id);
            }finally{release.countDown();caller.shutdownNow();service.close();}
        }
    }
    @Test void joinRejectsAnExpiredRoomRemovedDuringBankLookupWithoutWritingMembership()throws Exception{
        removedRoomDuringBankLookup(true,false);
    }
    @Test void joinCodeRejectsLastPlayerCleanupDuringBankLookupWithoutWritingMembership()throws Exception{
        removedRoomDuringBankLookup(false,true);
    }
    private void removedRoomDuringBankLookup(boolean expired,boolean byCode)throws Exception{
        BattleStore store=mock(BattleStore.class);BattleService service=new BattleService(store,mapper);long now=System.currentTimeMillis();
        BattleMatch r=new BattleMatch(expired?now-600_001:now,new Random(9));r.lobbyMode="custom";r.joinCode="ABCDEF";
        UUID host=UUID.randomUUID(),id=UUID.randomUUID();r.join(host,"host",mapper.readTree("{}"),null,expired?now:now-30_001);
        if(expired)r.attach(host,"host",now);service.rooms.put(r.id,r);service.membership.put(host,r.id);
        var player=new PlayerPrincipal(id,id,"joining");CountDownLatch entered=new CountDownLatch(1),release=new CountDownLatch(1);
        when(store.bank(id)).thenAnswer(call->{assertThat(Thread.holdsLock(r)).isFalse();entered.countDown();release.await();return mapper.readTree("{}");});
        ExecutorService caller=Executors.newSingleThreadExecutor();
        try{
            Future<Object> joined=caller.submit(()->byCode?service.joinCode(player,r.joinCode,null):service.join(player,r.id,null));assertThat(entered.await(2,TimeUnit.SECONDS)).isTrue();
            service.tickAt(now);assertThat(service.rooms).doesNotContainKey(r.id);release.countDown();
            Throwable failure=catchThrowable(()->joined.get(2,TimeUnit.SECONDS));assertThat(failure).isInstanceOf(ExecutionException.class).hasCauseInstanceOf(ApiProblem.class);
            assertThat(((ApiProblem)failure.getCause()).status()).isEqualTo(404);assertThat(service.membership).doesNotContainKey(id);assertThat(r.players).doesNotContainKey(id);assertThat(service.mine(id)).isNull();
        }finally{release.countDown();caller.shutdownNow();service.close();}
    }
    @Test void commitWaitsForATickAndDuplicateStartSharesOneFullCountdown()throws Exception{
        BattleStore store=mock(BattleStore.class);BattleService service=new BattleService(store,mapper);BattleMatch r=lobby(service);
        CountDownLatch entered=new CountDownLatch(1),release=new CountDownLatch(1);
        doAnswer(call->{assertThat(Thread.holdsLock(r)).isFalse();entered.countDown();release.await();return null;}).when(store).startedSnapshot(any());
        try{
            CompletableFuture<Void> first=service.start(r,4_100);assertThat(entered.await(2,TimeUnit.SECONDS)).isTrue();
            assertThat(service.start(r,4_200)).isSameAs(first);service.tickAt(20_000);
            assertThat(first).isNotDone();assertThat(r.phase).isEqualTo("waiting");
            release.countDown();activate(service,first,30_000);
            assertThat(r.phase).isEqualTo("countdown");assertThat(r.startsAt).isEqualTo(33_000);
            service.tickAt(32_999);assertThat(r.phase).isEqualTo("countdown");service.tickAt(33_000);assertThat(r.phase).isEqualTo("playing");
            verify(store,times(1)).startedSnapshot(BattleStore.startOf(r));verify(store,never()).aborted(any(),any());
        }finally{release.countDown();service.close();}
    }
    @Test void readinessRevertingBeforeCommitStillCancelsTheOriginalAttempt()throws Exception{
        BattleStore store=mock(BattleStore.class);BattleService service=new BattleService(store,mapper);BattleMatch r=lobby(service);
        CountDownLatch entered=new CountDownLatch(1),release=new CountDownLatch(1);
        doAnswer(call->{entered.countDown();release.await();return null;}).when(store).startedSnapshot(any());
        try{
            var start=service.start(r,4_100);assertThat(entered.await(2,TimeUnit.SECONDS)).isTrue();UUID player=r.host;
            r.ready(player,false);r.ready(player,true);assertThat(r.canStart()).isTrue();release.countDown();start.get(2,TimeUnit.SECONDS);
            service.tickAt(5_000);assertThat(r.phase).isEqualTo("waiting");verify(store).aborted(r.id,BattleStore.COUNTDOWN_CANCEL);
        }finally{release.countDown();service.close();}
    }
    @Test void repeatedReadyDoesNotCancelPendingStart()throws Exception{
        BattleStore store=mock(BattleStore.class);BattleService service=new BattleService(store,mapper);BattleMatch r=lobby(service);
        CountDownLatch entered=new CountDownLatch(1),release=new CountDownLatch(1);
        doAnswer(call->{entered.countDown();release.await();return null;}).when(store).startedSnapshot(any());
        try{
            var start=service.start(r,4_100);assertThat(entered.await(2,TimeUnit.SECONDS)).isTrue();
            r.ready(r.host,true);release.countDown();activate(service,start,5_000);
            assertThat(r.phase).isEqualTo("countdown");verify(store,never()).aborted(any(),any());
        }finally{release.countDown();service.close();}
    }
    @Test void readinessChangesAfterCommitAreCheckedAgainAtActivation()throws Exception{
        BattleStore store=mock(BattleStore.class);BattleService service=new BattleService(store,mapper);BattleMatch r=lobby(service),barrier=lobby(service);
        CountDownLatch nextEntered=new CountDownLatch(1),release=new CountDownLatch(1);
        doAnswer(call->{if(((BattleStore.Start)call.getArgument(0)).id().equals(barrier.id)){nextEntered.countDown();release.await();}return null;}).when(store).startedSnapshot(any());
        try{
            var start=service.start(r,4_100);service.start(barrier,4_100);assertThat(nextEntered.await(2,TimeUnit.SECONDS)).isTrue();
            assertThat(r.phase).isEqualTo("waiting");assertThat(start).isNotDone();r.ready(r.host,false);r.ready(r.host,true);
            service.tickAt(8_000);assertThat(r.phase).isEqualTo("waiting");release.countDown();start.get(2,TimeUnit.SECONDS);verify(store).aborted(r.id,BattleStore.COUNTDOWN_CANCEL);
        }finally{release.countDown();service.close();}
    }
    @Test void detachAndReconnectInvalidateAPendingStartEvenWhenEveryoneIsReadyAgain()throws Exception{
        BattleStore store=mock(BattleStore.class);BattleService service=new BattleService(store,mapper);BattleMatch r=lobby(service);
        CountDownLatch entered=new CountDownLatch(1),release=new CountDownLatch(1);
        doAnswer(call->{entered.countDown();release.await();return null;}).when(store).startedSnapshot(any());
        try{
            var start=service.start(r,4_100);assertThat(entered.await(2,TimeUnit.SECONDS)).isTrue();var p=r.member(r.host);
            r.detach(p.id,p.socket,4_200);r.attach(p.id,"replacement",4_300);r.ready(p.id,true);assertThat(r.canStart()).isTrue();
            release.countDown();start.get(2,TimeUnit.SECONDS);assertThat(r.phase).isEqualTo("waiting");verify(store).aborted(r.id,BattleStore.COUNTDOWN_CANCEL);
        }finally{release.countDown();service.close();}
    }
    @Test void joiningDuringPendingStartIsAllowedAndCancelsTheCapturedRoster()throws Exception{
        BattleStore store=mock(BattleStore.class);BattleService service=new BattleService(store,mapper);BattleMatch r=lobby(service);
        CountDownLatch entered=new CountDownLatch(1),release=new CountDownLatch(1);
        doAnswer(call->{entered.countDown();release.await();return null;}).when(store).startedSnapshot(any());
        try{
            var start=service.start(r,4_100);assertThat(entered.await(2,TimeUnit.SECONDS)).isTrue();UUID id=UUID.randomUUID();
            when(store.bank(id)).thenAnswer(call->{assertThat(Thread.holdsLock(r)).isFalse();return mapper.readTree("{}");});
            service.join(new PlayerPrincipal(id,id,"late"),r.id,null);r.attach(id,"late",System.currentTimeMillis());r.ready(id,true);assertThat(r.canStart()).isTrue();
            release.countDown();start.get(2,TimeUnit.SECONDS);assertThat(r.phase).isEqualTo("waiting");verify(store).aborted(r.id,BattleStore.COUNTDOWN_CANCEL);
        }finally{release.countDown();service.close();}
    }
    @Test void failedStartCompletesExceptionallyAndCanBeRetriedWithoutCountdown()throws Exception{
        BattleStore store=mock(BattleStore.class);BattleService service=new BattleService(store,mapper);BattleMatch r=lobby(service);
        doThrow(new IllegalStateException("unavailable")).doNothing().when(store).startedSnapshot(any());
        try{
            assertThatThrownBy(()->service.start(r,4_100).get(2,TimeUnit.SECONDS)).hasCauseInstanceOf(IllegalStateException.class);
            assertThat(r.phase).isEqualTo("waiting");assertThat(service.recorded).doesNotContain(r.id);
            var retry=service.start(r,5_000);activate(service,retry,8_000);assertThat(r.startsAt).isEqualTo(11_000);verify(store,times(2)).startedSnapshot(any());
        }finally{service.close();}
    }
    @Test void failedAbortPreventsRestartUntilTheSameCancellationIsConfirmed()throws Exception{
        BattleStore store=mock(BattleStore.class);BattleService service=new BattleService(store,mapper);BattleMatch r=lobby(service);
        CountDownLatch entered=new CountDownLatch(1),release=new CountDownLatch(1),abortFailed=new CountDownLatch(1);
        doAnswer(call->{entered.countDown();release.await();return null;}).when(store).startedSnapshot(any());
        doAnswer(call->{abortFailed.countDown();throw new IllegalStateException("abort unavailable");}).doNothing().when(store).aborted(r.id,BattleStore.COUNTDOWN_CANCEL);
        try{
            var first=service.start(r,4_100);assertThat(entered.await(2,TimeUnit.SECONDS)).isTrue();r.ready(r.host,false);r.ready(r.host,true);release.countDown();
            assertThat(abortFailed.await(2,TimeUnit.SECONDS)).isTrue();assertThat(service.start(r,4_300)).isSameAs(first);assertThat(first).isNotDone();
            await(()->{service.tickAt(5_000);return first.isDone();});first.get(1,TimeUnit.SECONDS);
            assertThat(r.phase).isEqualTo("waiting");verify(store,times(1)).startedSnapshot(any());verify(store,times(2)).aborted(r.id,BattleStore.COUNTDOWN_CANCEL);
            var retry=service.start(r,6_000);activate(service,retry,6_000);assertThat(r.phase).isEqualTo("countdown");verify(store,times(2)).startedSnapshot(any());
        }finally{release.countDown();service.close();}
    }
    @Test void boundedQueueRejectsWithoutRunningDatabaseWorkOnTheCaller()throws Exception{
        BattleStore store=mock(BattleStore.class);BattleService service=new BattleService(store,mapper,1,200);BattleMatch first=lobby(service),second=lobby(service),third=lobby(service);
        CountDownLatch entered=new CountDownLatch(1),release=new CountDownLatch(1);Thread caller=Thread.currentThread();
        doAnswer(call->{assertThat(Thread.currentThread()).isNotSameAs(caller);entered.countDown();release.await();return null;}).when(store).startedSnapshot(any());
        try{
            var a=service.start(first,4_100);assertThat(entered.await(2,TimeUnit.SECONDS)).isTrue();var b=service.start(second,4_100);var rejected=service.start(third,4_100);
            assertThatThrownBy(()->rejected.get(1,TimeUnit.SECONDS)).hasCauseInstanceOf(RejectedExecutionException.class);
            assertThat(third.phase).isEqualTo("waiting");verify(store,times(1)).startedSnapshot(any());release.countDown();
            activate(service,a,5_000);activate(service,b,5_000);var retry=service.start(third,5_000);activate(service,retry,6_000);assertThat(third.startsAt).isEqualTo(9_000);
        }finally{release.countDown();service.close();}
    }
    @Test void countdownCancellationMustCommitBeforeAReadyLobbyCanRestart()throws Exception{
        BattleStore store=mock(BattleStore.class);BattleService service=new BattleService(store,mapper);BattleMatch r=lobby(service);
        CountDownLatch abortEntered=new CountDownLatch(1),release=new CountDownLatch(1);
        doAnswer(call->{assertThat(Thread.holdsLock(r)).isFalse();abortEntered.countDown();release.await();return null;}).when(store).aborted(r.id,BattleStore.COUNTDOWN_CANCEL);
        try{
            activate(service,service.start(r,4_100),4_100);var p=r.member(r.host);r.detach(p.id,p.socket,4_200);service.tickAt(4_200);
            assertThat(abortEntered.await(2,TimeUnit.SECONDS)).isTrue();assertThat(r.phase).isEqualTo("waiting");r.attach(p.id,"replacement",4_300);for(var member:r.players.values())r.ready(member.id,true);
            assertThatThrownBy(()->service.start(r,4_300)).hasMessageContaining("취소");verify(store,times(1)).startedSnapshot(any());release.countDown();
            AtomicReference<CompletableFuture<Void>> retry=new AtomicReference<>();await(()->{try{retry.set(service.start(r,4_400));return true;}catch(IllegalArgumentException waiting){return false;}});
            activate(service,retry.get(),5_000);assertThat(r.startsAt).isEqualTo(8_000);verify(store,times(2)).startedSnapshot(any());
        }finally{release.countDown();service.close();}
    }
    @Test void asynchronousStartFailureIsDeniedOnlyToTheCurrentInitiatingConnection()throws Exception{
        for(boolean replace:new boolean[]{false,true}){
            BattleStore store=mock(BattleStore.class);BattleService service=new BattleService(store,mapper);BattleMatch r=lobby(service);UUID host=r.host;
            BlockingQueue<JsonNode> original=new LinkedBlockingQueue<>(),replacement=new LinkedBlockingQueue<>();
            var identity=new PlayerPrincipal(host,host,"host");service.attach(r.id,identity,socket("original",original));assertThat(original.poll(2,TimeUnit.SECONDS)).isNotNull();r.ready(host,true);
            CountDownLatch entered=new CountDownLatch(1),release=new CountDownLatch(1);
            doAnswer(call->{entered.countDown();release.await();throw new IllegalStateException("start failed");}).when(store).startedSnapshot(any());
            try{
                service.receive("original",mapper.readTree("{\"t\":\"start\"}"));assertThat(entered.await(2,TimeUnit.SECONDS)).isTrue();var pending=service.start(r,4_100);
                if(replace){service.attach(r.id,identity,socket("replacement",replacement));assertThat(replacement.poll(2,TimeUnit.SECONDS)).isNotNull();}
                release.countDown();assertThatThrownBy(()->pending.get(2,TimeUnit.SECONDS)).hasCauseInstanceOf(IllegalStateException.class);
                if(replace){assertThat(original.poll(100,TimeUnit.MILLISECONDS)).isNull();assertThat(replacement.poll(100,TimeUnit.MILLISECONDS)).isNull();}
                else{JsonNode denied=original.poll(2,TimeUnit.SECONDS);assertThat(denied).isNotNull();assertThat(denied.path("t").asText()).isEqualTo("denied");}
                assertThat(r.phase).isEqualTo("waiting");
            }finally{release.countDown();service.close();}
        }
    }
    @Test void finishRetriesTheOriginalImmutableResultAfterPlayersHaveChanged()throws Exception{
        BattleStore store=mock(BattleStore.class);BattleService service=new BattleService(store,mapper);BattleMatch r=lobby(service);r.phase="finished";r.finishedAt=4_000;
        var p=r.players.values().iterator().next();p.placement=0;p.kills=3;p.damage=12.6;p.survived=45.5;
        List<BattleStore.Result> requests=new CopyOnWriteArrayList<>();AtomicInteger calls=new AtomicInteger();
        doAnswer(call->{requests.add(call.getArgument(0));if(calls.incrementAndGet()==1)throw new IllegalStateException("unknown commit outcome");return null;}).when(store).finishedSnapshot(any());
        try{
            service.tickAt(4_100);await(()->requests.size()==1&&!service.saving.containsKey(r.id));
            p.placement=99;p.kills=88;p.damage=999;p.survived=999;r.players.remove(p.id);
            service.tickAt(4_200);await(()->service.recorded.contains(r.id));assertThat(requests).hasSize(2);assertThat(requests.get(1)).isSameAs(requests.get(0));
            assertThat(requests.getFirst().rows().getFirst()).isEqualTo(new BattleStore.Row(p.id,1,3,13,45.5));
            assertThatThrownBy(()->requests.getFirst().rows().clear()).isInstanceOf(UnsupportedOperationException.class);
            service.tickAt(4_300);verify(store,times(2)).finishedSnapshot(any());
        }finally{service.close();}
    }
    @Test void cleanupRetainsAnUnsavedTerminalRoomAndItsRecipientEvents()throws Exception{
        BattleStore store=mock(BattleStore.class);BattleService service=new BattleService(store,mapper);BattleMatch r=lobby(service);r.phase="finished";r.finishedAt=4_000;
        BlockingQueue<JsonNode> messages=new LinkedBlockingQueue<>();UUID id=r.host;service.attach(r.id,new PlayerPrincipal(id,id,"host"),socket("result",messages));assertThat(messages.poll(2,TimeUnit.SECONDS)).isNotNull();
        r.member(id).events.add(BattleMatch.map("type","hit","damage",17));CountDownLatch entered=new CountDownLatch(1),release=new CountDownLatch(1);
        doAnswer(call->{entered.countDown();release.await();return null;}).when(store).finishedSnapshot(any());
        try{
            service.tickAt(65_000);assertThat(entered.await(2,TimeUnit.SECONDS)).isTrue();JsonNode pending=messages.poll(2,TimeUnit.SECONDS);
            assertThat(pending.path("resultSaved").asBoolean()).isFalse();assertThat(pending.path("room").path("events").get(0).path("damage").asInt()).isEqualTo(17);assertThat(service.rooms).containsKey(r.id);
            service.tickAt(65_100);JsonNode next=messages.poll(2,TimeUnit.SECONDS);assertThat(next.path("room").path("events").isEmpty()).isTrue();
            var saved=service.saving.get(r.id);release.countDown();saved.get(2,TimeUnit.SECONDS);assertThat(service.recorded).contains(r.id);
            service.tickAt(65_200);assertThat(service.rooms).doesNotContainKey(r.id);
        }finally{release.countDown();service.close();}
    }
    @Test void expiringWaitingRoomWaitsForStartCompensationBeforeCleanup()throws Exception{
        BattleStore store=mock(BattleStore.class);BattleService service=new BattleService(store,mapper);BattleMatch r=lobby(service);
        CountDownLatch entered=new CountDownLatch(1),release=new CountDownLatch(1);
        doAnswer(call->{entered.countDown();release.await();return null;}).when(store).startedSnapshot(any());
        try{
            var start=service.start(r,4_100);assertThat(entered.await(2,TimeUnit.SECONDS)).isTrue();service.tickAt(602_000);assertThat(service.rooms).containsKey(r.id);
            release.countDown();start.get(2,TimeUnit.SECONDS);verify(store).aborted(r.id,BattleStore.COUNTDOWN_CANCEL);service.tickAt(602_100);
            assertThat(service.rooms).doesNotContainKey(r.id);assertThat(r.phase).isEqualTo("waiting");
        }finally{release.countDown();service.close();}
    }
    @Test void removedRoomCannotBeActivatedByACommittedStartCallback()throws Exception{
        BattleStore store=mock(BattleStore.class);BattleService service=new BattleService(store,mapper);BattleMatch r=lobby(service);
        CountDownLatch entered=new CountDownLatch(1),release=new CountDownLatch(1);
        doAnswer(call->{entered.countDown();release.await();return null;}).when(store).startedSnapshot(any());
        try{
            var start=service.start(r,4_100);assertThat(entered.await(2,TimeUnit.SECONDS)).isTrue();service.rooms.remove(r.id);release.countDown();start.get(2,TimeUnit.SECONDS);
            service.tickAt(5_000);assertThat(service.rooms).doesNotContainKey(r.id);assertThat(r.phase).isEqualTo("waiting");verify(store).aborted(r.id,BattleStore.COUNTDOWN_CANCEL);
        }finally{release.countDown();service.close();}
    }
    @Test void shutdownDrainsOutsideRoomLocksAndAbortsAStartThatCommitsDuringClose()throws Exception{
        BattleStore store=mock(BattleStore.class);BattleService service=new BattleService(store,mapper,16,1_000);BattleMatch r=lobby(service);
        CountDownLatch entered=new CountDownLatch(1),release=new CountDownLatch(1),closed=new CountDownLatch(1);
        doAnswer(call->{entered.countDown();release.await();return null;}).when(store).startedSnapshot(any());
        doAnswer(call->{assertThat(Thread.holdsLock(r)).isFalse();return null;}).when(store).aborted(r.id,BattleStore.SERVER_STOP);
        var start=service.start(r,4_100);assertThat(entered.await(2,TimeUnit.SECONDS)).isTrue();
        Thread closer=new Thread(()->{service.close();closed.countDown();});closer.start();
        try{
            await(()->closer.getState()==Thread.State.TIMED_WAITING);synchronized(r){assertThat(r.phase).isEqualTo("waiting");}release.countDown();
            assertThat(closed.await(2,TimeUnit.SECONDS)).isTrue();verify(store).aborted(r.id,BattleStore.SERVER_STOP);assertThat(r.phase).isEqualTo("waiting");assertThat(service.recorded).doesNotContain(r.id);
            assertThatThrownBy(()->service.start(r,8_000)).isInstanceOf(IllegalArgumentException.class);assertThat(start).isDone();
        }finally{release.countDown();closer.join(2_000);service.close();}
    }
    @Test void shutdownHasABoundAndNeverConfirmsABlockedResult()throws Exception{
        BattleStore store=mock(BattleStore.class);BattleService service=new BattleService(store,mapper,16,30);BattleMatch r=lobby(service);r.phase="finished";r.finishedAt=4_000;
        CountDownLatch entered=new CountDownLatch(1),release=new CountDownLatch(1),returned=new CountDownLatch(1);
        doAnswer(call->{entered.countDown();while(release.getCount()>0)try{release.await();}catch(InterruptedException ignored){}returned.countDown();throw new IllegalStateException("connection closed");}).when(store).finishedSnapshot(any());
        try{
            service.tickAt(4_100);assertThat(entered.await(2,TimeUnit.SECONDS)).isTrue();var save=service.saving.get(r.id);long before=System.nanoTime();service.close();
            assertThat(TimeUnit.NANOSECONDS.toMillis(System.nanoTime()-before)).isLessThan(1_000);assertThat(service.recorded).doesNotContain(r.id);assertThat(save).isCompletedExceptionally();
            release.countDown();assertThat(returned.await(2,TimeUnit.SECONDS)).isTrue();assertThat(service.recorded).doesNotContain(r.id);
        }finally{release.countDown();service.close();}
    }
    @Test void snapshotCaptureRejectsPracticeAndResultOwnsItsRows(){
        BattleStore store=mock(BattleStore.class);BattleService service=new BattleService(store,mapper);BattleMatch r=lobby(service);r.practice=true;
        try{
            assertThatThrownBy(()->BattleStore.startOf(r)).isInstanceOf(IllegalArgumentException.class);
            assertThatThrownBy(()->BattleStore.resultOf(r)).isInstanceOf(IllegalArgumentException.class);
            ArrayList<BattleStore.Row> rows=new ArrayList<>();rows.add(new BattleStore.Row(r.host,1,2,3,4));BattleStore.Result result=new BattleStore.Result(r.id,rows);rows.clear();
            assertThat(result.rows()).containsExactly(new BattleStore.Row(r.host,1,2,3,4));verifyNoInteractions(store);
        }finally{service.close();}
    }
}
