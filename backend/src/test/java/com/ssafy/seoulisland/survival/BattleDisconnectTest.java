package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.web.socket.*;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import tools.jackson.databind.json.JsonMapper;

/**
 * 끊김 · 경쟁 조건 (5번 추가할 일 4장 D-1~D-10, H2 · H3). D-4 의 실제 DB 확인은 {@link BattlePostgresTest#d04_everyoneLeftIsAbortedAsAllLeftWithNoResultsOrXp}.
 * 중단 경기 보상 규칙: status='finished' 로 확정된 판만 결과 · 경험치. aborted (전원 이탈 포함) 는 아무것도 없다.
 */
class BattleDisconnectTest {
    final JsonMapper mapper=new JsonMapper();

    BattleMatch room(String mode){
        BattleMatch r=new BattleMatch(1_000,new Random(7));r.gameMode=mode;
        for(int i=0;i<4;i++){UUID id=UUID.randomUUID();r.join(id,"주민"+i,mapper.readTree("{}"),null,1_000);r.attach(id,"socket"+i,1_000);}
        r.start(1_000);r.tick(4_050);assertThat(r.phase).isEqualTo("playing");return r;
    }
    static List<BattleMatch.Fighter> fighters(BattleMatch r){return new ArrayList<>(r.players.values());}
    static void advance(BattleMatch r,int ms){for(int i=0;i<ms;i+=50)r.tick(r.lastStep+50);}
    static void await(Callable<Boolean> condition)throws Exception{
        long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
        while(System.nanoTime()<deadline){if(condition.call())return;Thread.sleep(10);}
        assertThat(condition.call()).as("기다린 조건").isTrue();
    }

    /** 방 하나를 BattleService 에 올리고 사람마다 가짜 소켓을 붙인다. DB 호출은 tick 스레드 · 방 잠금 밖인지 기록한다 */
    final class Wire implements AutoCloseable {
        final BattleStore store=mock(BattleStore.class);
        final BattleService service=new BattleService(store,mapper);
        final BattleMatch room;
        final Map<UUID,String> socket=new HashMap<>();
        final Map<UUID,WebSocketSession> raw=new HashMap<>();
        final List<String> dbThreads=new CopyOnWriteArrayList<>();
        final List<Boolean> dbHeldRoomLock=new CopyOnWriteArrayList<>();
        int serial;
        Wire(BattleMatch room){
            this.room=room;
            when(store.bank(any())).thenReturn(mapper.readTree("{}"));
            doAnswer(call->{dbThreads.add(Thread.currentThread().getName());dbHeldRoomLock.add(Thread.holdsLock(room));return null;}).when(store).aborted(any(),any());
            doAnswer(call->{dbThreads.add(Thread.currentThread().getName());dbHeldRoomLock.add(Thread.holdsLock(room));return null;}).when(store).finishedSnapshot(any());
            service.rooms.put(room.id,room);
            for(var p:room.players.values()){service.membership.put(p.id,room.id);connect(p.id);}
        }
        WebSocketSession connect(UUID id){
            String sid="dc-"+(++serial);var s=mock(WebSocketSession.class);
            when(s.getId()).thenReturn(sid);when(s.isOpen()).thenReturn(true);
            service.attach(room.id,new PlayerPrincipal(id,id,"p"),s);socket.put(id,sid);raw.put(id,s);return s;
        }
        void send(UUID id,String json){service.receive(socket.get(id),mapper.readTree(json));}
        void send(String socketId,String json){service.receive(socketId,mapper.readTree(json));}
        void tick(){service.tickAt(room.lastStep+50);}
        @Override public void close(){service.close();}
    }

    // ---- D-1 팀원 이탈 ----

    @Test void d01_teammateLeavingEliminatesOnlyThemAndLastOfTeamLeavingGivesOtherTeamLastStanding()throws Exception{
        var r=room("team");var one=fighters(r).stream().filter(p->p.team==1).toList();var two=fighters(r).stream().filter(p->p.team==2).toList();
        try(var w=new Wire(r)){
            w.send(one.get(0).id,"{\"t\":\"leave\"}");
            assertThat(one.get(0).left).isTrue();assertThat(one.get(0).alive).isFalse();assertThat(one.get(0).eliminationCause).isEqualTo("leave");
            assertThat(r.phase).isEqualTo("playing");assertThat(one.get(1).alive).isTrue();assertThat(one.get(1).left).isFalse();
            w.send(one.get(1).id,"{\"t\":\"leave\"}");
            assertThat(r.phase).isEqualTo("finished");assertThat(r.endReason).isEqualTo("last_standing");
            assertThat(two).allMatch(p->p.placement==1&&p.alive);assertThat(one).allMatch(p->p.placement==2);
            w.tick();
            var captor=ArgumentCaptor.forClass(BattleStore.Result.class);verify(w.store,timeout(3_000)).finishedSnapshot(captor.capture());
            for(var row:captor.getValue().rows()){
                boolean leaver=one.stream().anyMatch(p->p.id.equals(row.playerId()));
                assertThat(row.left()).isEqualTo(leaver);
                if(leaver)assertThat(BattleXp.award(r.id,row,4).xp()).isZero();
            }
            verify(w.store,never()).aborted(any(),any());
        }
    }

    // ---- D-2 · D-2b 재접속 유예 ----

    @Test void d02_reconnectAt29_9SecondsKeepsHpPositionGunAndAmmoAndInputStaysStopped(){
        var r=room("solo");var p=fighters(r).getFirst();
        p.hp=37;p.guns[0]=new BattleMatch.Gun("rifle");p.guns[0].magazine=7;p.ammo.put("rifle",21);p.lastSeq=41;
        r.input(p.id,42,1,0,0,0,false,false,false,false,false,false,false,r.lastStep);
        double x=p.x,z=p.z;String gun=p.guns[0].id;long detachedAt=r.lastStep;
        r.detach(p.id,p.socket,detachedAt);
        assertThat(p.ix).isZero();assertThat(p.iz).isZero();assertThat(p.fire).isFalse();
        while(r.lastStep+50<=detachedAt+29_900)r.tick(r.lastStep+50);
        assertThat(p.left).isFalse();assertThat(p.alive).isTrue();assertThat(p.x).isEqualTo(x);assertThat(p.z).isEqualTo(z);
        r.attach(p.id,"again",detachedAt+29_900);
        assertThat(p.hp).isEqualTo(37);assertThat(p.guns[0].id).isEqualTo(gun);assertThat(p.guns[0].magazine).isEqualTo(7);assertThat(p.ammo.get("rifle")).isEqualTo(21);
        assertThat(p.processedSeq).isEqualTo(p.lastSeq);assertThat(p.ix).isZero();
    }
    @Test void d02b_after30SecondsTheDetachedPlayerLeavesAndCannotReattach()throws Exception{
        var r=room("solo");var p=fighters(r).getFirst();
        try(var w=new Wire(r)){
            w.service.detach(w.socket.get(p.id));long detachedAt=r.lastStep;p.detachedAt=detachedAt;
            while(r.lastStep<detachedAt+30_000)w.tick();
            assertThat(p.left).isTrue();assertThat(p.alive).isFalse();assertThat(p.eliminationCause).isEqualTo("leave");
            assertThat(w.service.membership).doesNotContainKey(p.id);
            // BattleSocket 은 이 예외를 4403 "매칭에 다시 참가해 주세요" 로 닫는다
            var late=mock(WebSocketSession.class);when(late.getId()).thenReturn("late");
            assertThatThrownBy(()->w.service.attach(r.id,new PlayerPrincipal(p.id,p.id,"p"),late)).isInstanceOf(IllegalArgumentException.class);
        }
    }

    // ---- D-3 끝난 순간 나가기 (H2) ----

    @Test void d03_leavingAfterFinishOnlyClearsTheSocketAndKeepsWinnerAliveWithPlacementAndGuns()throws Exception{
        var r=room("solo");var ps=fighters(r);var winner=ps.getFirst();winner.guns[0]=new BattleMatch.Gun("pistol");
        for(int i=1;i<4;i++)r.hurt(ps.get(i),100,winner);r.resolveDeaths(r.lastStep);
        assertThat(r.phase).isEqualTo("finished");
        try(var w=new Wire(r)){
            w.tick();
            var captor=ArgumentCaptor.forClass(BattleStore.Result.class);verify(w.store,timeout(3_000)).finishedSnapshot(captor.capture());
            int loot=r.loot.size();
            w.send(winner.id,"{\"t\":\"leave\"}");
            assertThat(winner.left).isTrue();assertThat(winner.socket).isNull();
            assertThat(winner.alive).isTrue();assertThat(winner.hp).isPositive();assertThat(winner.placement).isEqualTo(1);assertThat(winner.guns[0]).isNotNull();
            assertThat(winner.eliminationCause).isNull();assertThat(r.loot).hasSize(loot);assertThat(r.endReason).isEqualTo("last_standing");
            var saved=captor.getValue().rows().stream().filter(row->row.playerId().equals(winner.id)).findFirst().orElseThrow();
            assertThat(saved.placement()).isEqualTo(1);assertThat(saved.left()).isFalse();
            w.tick();verify(w.store,times(1)).finishedSnapshot(any());
        }
    }
    @Test void d03_leaveBetweenFinishAndTheNextTickDoesNotChangeTheSavedResult()throws Exception{
        var r=room("solo");var ps=fighters(r);
        try(var w=new Wire(r)){
            // 마지막 경쟁자가 나가서 끝남 → 저장(tick) 전에 우승자도 나감: 우승자 결과는 끝난 순간 그대로 (left=false · 1위)
            for(int i=2;i<4;i++)r.hurt(ps.get(i),100,ps.getFirst());r.resolveDeaths(r.lastStep);
            w.send(ps.get(1).id,"{\"t\":\"leave\"}");assertThat(r.phase).isEqualTo("finished");
            w.send(ps.get(0).id,"{\"t\":\"leave\"}");
            w.tick();
            var captor=ArgumentCaptor.forClass(BattleStore.Result.class);verify(w.store,timeout(3_000)).finishedSnapshot(captor.capture());
            var saved=captor.getValue().rows().stream().filter(row->row.playerId().equals(ps.getFirst().id)).findFirst().orElseThrow();
            assertThat(saved.left()).isFalse();assertThat(saved.placement()).isEqualTo(1);assertThat(BattleXp.award(r.id,saved,4).xp()).isPositive();
        }
    }

    // ---- D-3b 같은 tick 의 끝남 + leave 요청 (스레드 두 개 + latch) ----

    @Test void d03b_finishingTickAndConcurrentLeaveSerializeAndSaveTheFinishMomentSnapshot()throws Exception{
        for(int round=0;round<20;round++){
            var r=room("solo");var ps=fighters(r);var a=ps.get(0);var b=ps.get(1);
            for(int i=2;i<4;i++)r.hurt(ps.get(i),100,a);r.resolveDeaths(r.lastStep);
            r.elapsed=480*r.scale-.01; // 다음 step 에서 time_limit 으로 끝난다
            try(var w=new Wire(r);var pool=Executors.newFixedThreadPool(2)){
                var ready=new CountDownLatch(2);var go=new CountDownLatch(1);
                var tick=pool.submit(()->{ready.countDown();go.await();w.tick();return null;});
                var leave=pool.submit(()->{ready.countDown();go.await();w.send(b.id,"{\"t\":\"leave\"}");return null;});
                assertThat(ready.await(3,TimeUnit.SECONDS)).isTrue();go.countDown();tick.get(3,TimeUnit.SECONDS);leave.get(3,TimeUnit.SECONDS);
                w.tick();
                assertThat(r.phase).isEqualTo("finished");assertThat(b.left).isTrue();
                var captor=ArgumentCaptor.forClass(BattleStore.Result.class);verify(w.store,timeout(3_000).times(1)).finishedSnapshot(captor.capture());
                var rows=captor.getValue().rows();var savedA=rows.stream().filter(x->x.playerId().equals(a.id)).findFirst().orElseThrow();var savedB=rows.stream().filter(x->x.playerId().equals(b.id)).findFirst().orElseThrow();
                assertThat(savedA.placement()).isEqualTo(1);assertThat(savedA.left()).isFalse();
                if(r.endReason.equals("time_limit")){ // tick 이 먼저: 둘 다 살아서 1위, B 는 끝난 뒤 나감 → 저장 결과는 left=false
                    assertThat(savedB.placement()).isEqualTo(1);assertThat(savedB.left()).isFalse();assertThat(b.alive).isTrue();
                }else{ // leave 가 먼저: B 탈락 · A 마지막 생존
                    assertThat(r.endReason).isEqualTo("last_standing");assertThat(savedB.left()).isTrue();assertThat(savedB.placement()).isEqualTo(2);
                }
                for(var row:rows)assertThat(row.placement()).isEqualTo(r.players.get(row.playerId()).placement);
                assertThat(w.dbThreads).allMatch(name->name.equals("battle-persistence"));assertThat(w.dbHeldRoomLock).containsOnly(false);
            }
        }
    }

    // ---- D-4 · D-4b 사람이 전부 나감 (H3) ----
    // 한 명씩 차례로 나가면 마지막 생존자가 먼저 last_standing 으로 이긴다 (D-4b · D-1). 나가지 않은 사람이 0명이 되는 건
    // 같은 순간 모두 빠질 때 (30초 만료가 함께 지남 · 노드 연결 끊김) — 그 판은 결과 없이 aborted · all_left.

    /** 모두 끊긴 채 30초가 함께 지나게 한다 (만료는 BattleMatch.tick 안에서 한 번에 처리) */
    static long detachEveryone(Wire w){
        long at=w.room.lastStep;
        for(var p:fighters(w.room)){w.service.detach(w.socket.get(p.id));p.detachedAt=at;}
        return at+30_000;
    }
    @Test void d04_everyoneTimingOutTogetherAbortsAsAllLeftOnThePersistenceThreadWithNoResult()throws Exception{
        var r=room("solo");
        try(var w=new Wire(r)){
            long expiry=detachEveryone(w);
            w.service.tickAt(expiry-50);assertThat(r.phase).isEqualTo("playing");assertThat(fighters(r)).noneMatch(p->p.left);
            w.service.tickAt(expiry);
            assertThat(r.phase).isEqualTo("finished");assertThat(r.endReason).isEqualTo("all_left");assertThat(fighters(r)).allMatch(p->p.left&&!p.alive);
            verify(w.store,timeout(3_000)).aborted(r.id,BattleStore.ALL_LEFT);
            for(int i=1;i<=3;i++)w.service.tickAt(expiry+i*50);
            verify(w.store,times(1)).aborted(any(),any());verify(w.store,never()).finishedSnapshot(any());
            assertThat(w.dbThreads).containsExactly("battle-persistence");assertThat(w.dbHeldRoomLock).containsExactly(false);
            long[] t={expiry+200};await(()->{w.service.tickAt(t[0]+=50);return !w.service.rooms.containsKey(r.id);});
            assertThat(w.service.membership).isEmpty();
        }
    }
    @Test void d04_teamMatchWithEveryoneGoneIsAllLeftNotFirstPlaceForEveryone()throws Exception{
        var r=room("team");
        try(var w=new Wire(r)){
            w.service.tickAt(detachEveryone(w));
            assertThat(r.endReason).isEqualTo("all_left");
            verify(w.store,timeout(3_000)).aborted(r.id,BattleStore.ALL_LEFT);verify(w.store,never()).finishedSnapshot(any());
        }
        var direct=room("team");
        for(var p:fighters(direct)){p.left=true;p.socket=null;}
        direct.resolveDeaths(direct.lastStep);
        assertThat(direct.phase).isEqualTo("finished");assertThat(direct.endReason).isEqualTo("all_left");
        assertThat(fighters(direct)).allMatch(p->p.placement==0);
        var view=mapper.valueToTree(direct.view(fighters(direct).getFirst().id,direct.lastStep,false));
        assertThat(view.path("endReason").asText()).isEqualTo("all_left");assertThat(view.path("aborted").asBoolean()).isTrue();
    }
    @Test void d04_aliveButDeadSpectatorsStillCountAsPresentSoTheMatchIsNotAllLeft()throws Exception{
        var r=room("solo");var ps=fighters(r);r.hurt(ps.getFirst(),100,ps.get(1));r.resolveDeaths(r.lastStep);
        try(var w=new Wire(r)){
            long at=r.lastStep;for(int i=1;i<4;i++){w.service.detach(w.socket.get(ps.get(i).id));ps.get(i).detachedAt=at;}
            w.service.tickAt(at+30_000);
            // 관전 중인(나가지 않은) 사람이 남아 있으면 정상 종료로 저장 (전원 이탈 아님)
            assertThat(r.endReason).isEqualTo("last_standing");
            verify(w.store,timeout(3_000)).finishedSnapshot(any());verify(w.store,never()).aborted(any(),any());
        }
    }

    @Test void d04_practiceMatchIsNeverAllLeft(){
        var r=new BattleMatch(1_000,new Random(7));UUID me=UUID.randomUUID();r.join(me,"나",mapper.readTree("{}"),null,1_000);r.attach(me,"s",1_000);r.addPracticeBots(1_000);
        r.start(1_000);r.tick(4_050);r.leave(me,r.lastStep);
        assertThat(r.endReason).isNotEqualTo("all_left");
    }
    @Test void d04b_soloEveryoneButOneLeavesAndTheLastOneWinsNormally()throws Exception{
        var r=room("solo");var ps=fighters(r);
        try(var w=new Wire(r)){
            for(int i=1;i<4;i++)w.send(ps.get(i).id,"{\"t\":\"leave\"}");
            assertThat(r.phase).isEqualTo("finished");assertThat(r.endReason).isEqualTo("last_standing");assertThat(ps.getFirst().placement).isEqualTo(1);
            w.tick();
            var captor=ArgumentCaptor.forClass(BattleStore.Result.class);verify(w.store,timeout(3_000)).finishedSnapshot(captor.capture());
            var saved=captor.getValue().rows().stream().filter(row->row.playerId().equals(ps.getFirst().id)).findFirst().orElseThrow();
            assertThat(saved.left()).isFalse();assertThat(saved.placement()).isEqualTo(1);
            verify(w.store,never()).aborted(any(),any());
        }
    }
    @Test void d04_storeAcceptsAllLeftAsAnAbortReasonButStillRefusesUnknownOnes(){
        var store=new BattleStore(mock(org.springframework.jdbc.core.simple.JdbcClient.class,RETURNS_DEEP_STUBS),mapper);
        assertThatThrownBy(()->store.aborted(UUID.randomUUID(),"last_standing")).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(()->store.aborted(UUID.randomUUID(),"finished")).isInstanceOf(IllegalArgumentException.class);
        assertThatCode(()->store.aborted(UUID.randomUUID(),BattleStore.ALL_LEFT)).doesNotThrowAnyException();
    }

    // ---- 위조: 클라이언트 메시지로 all_left · 중단 · 결과를 만들 수 없다 ----

    @Test void forgedLeaveForOthersAndForgedResultOrAbortMessagesCannotEndTheMatch()throws Exception{
        var r=room("solo");var ps=fighters(r);var attacker=ps.getFirst();
        try(var w=new Wire(r)){
            UUID victim=ps.get(1).id;
            w.send(attacker.id,"{\"t\":\"leave\",\"player\":\""+victim+"\",\"playerId\":\""+victim+"\",\"id\":\""+victim+"\"}");
            assertThat(attacker.left).isTrue(); // leave 는 본문의 id 와 상관없이 보낸 사람 자신만 내보낸다
            for(int i=1;i<4;i++)assertThat(ps.get(i).left).isFalse();
            assertThat(r.phase).isEqualTo("playing");
            var other=ps.get(1);
            for(String forged:List.of("{\"t\":\"result\",\"endReason\":\"all_left\",\"placement\":1}","{\"t\":\"abort\",\"reason\":\"all_left\"}",
                "{\"t\":\"finish\",\"phase\":\"finished\",\"endReason\":\"all_left\"}","{\"t\":\"input\",\"seq\":1,\"x\":0,\"z\":0,\"yaw\":0,\"pitch\":0,\"left\":true,\"endReason\":\"all_left\"}"))
                w.send(other.id,forged);
            w.tick();
            assertThat(r.phase).isEqualTo("playing");assertThat(r.endReason).isNull();assertThat(fighters(r).stream().filter(p->!p.left).count()).isEqualTo(3);
            verify(w.store,never()).aborted(any(),any());verify(w.store,never()).finishedSnapshot(any());
            // 이미 나간 사람의 예전 소켓으로 다시 leave · 결과를 보내도 아무 일 없다
            String gone=w.socket.get(attacker.id);
            w.send(gone,"{\"t\":\"leave\"}");w.send(gone,"{\"t\":\"result\",\"endReason\":\"all_left\"}");
            assertThat(w.service.connections).doesNotContainKey(gone);assertThat(r.phase).isEqualTo("playing");
        }
    }

    // ---- D-5 · D-6 관전 ----

    @Test void d05_deadPlayerObservesALivingTeammateFirstThenAnySurvivor(){
        var r=new BattleMatch(1_000,new Random(7));r.gameMode="team";
        for(int i=0;i<6;i++){UUID id=UUID.randomUUID();r.join(id,"팀원"+i,mapper.readTree("{}"),null,1_000);r.attach(id,"t"+i,1_000);}
        r.start(1_000);r.tick(4_050);
        var one=fighters(r).stream().filter(p->p.team==1).toList();var two=fighters(r).stream().filter(p->p.team==2).toList();
        assertThat(one).hasSizeGreaterThanOrEqualTo(2);assertThat(two).isNotEmpty();
        var me=one.get(0);r.hurt(me,100,two.getFirst());r.resolveDeaths(r.lastStep);
        String observer=mapper.valueToTree(r.view(me.id,r.lastStep,false)).path("observer").asText();
        assertThat(one.stream().skip(1).map(p->p.id.toString())).contains(observer);
        var watched=r.players.get(UUID.fromString(observer));r.hurt(watched,100,two.getFirst());r.resolveDeaths(r.lastStep);
        String next=mapper.valueToTree(r.view(me.id,r.lastStep,false)).path("observer").asText();
        assertThat(next).isNotEqualTo(observer);assertThat(r.players.get(UUID.fromString(next)).alive).isTrue();
        if(one.size()>2)assertThat(r.players.get(UUID.fromString(next)).team).isEqualTo(1);
    }
    @Test void d05_soloObserverSwitchesWhenTheWatchedSurvivorDies(){
        var r=room("solo");var ps=fighters(r);var me=ps.getFirst();r.hurt(me,100,ps.get(1));r.resolveDeaths(r.lastStep);
        String observer=mapper.valueToTree(r.view(me.id,r.lastStep,false)).path("observer").asText();
        assertThat(observer).isNotEqualTo(me.id.toString());
        var watched=r.players.get(UUID.fromString(observer));r.hurt(watched,100,null);r.resolveDeaths(r.lastStep);
        String next=mapper.valueToTree(r.view(me.id,r.lastStep,false)).path("observer").asText();
        assertThat(next).isNotEqualTo(observer);assertThat(r.players.get(UUID.fromString(next)).alive).isTrue();
    }
    @Test void d06_spectatorInputAndActionsAreIgnored()throws Exception{
        var r=room("solo");var ps=fighters(r);var dead=ps.getFirst();r.hurt(dead,100,ps.get(1));r.resolveDeaths(r.lastStep);
        try(var w=new Wire(r)){
            double x=dead.x,z=dead.z;long seq=dead.lastSeq;
            w.send(dead.id,"{\"t\":\"input\",\"seq\":"+(seq+5)+",\"x\":1,\"z\":1,\"yaw\":0,\"pitch\":0,\"fire\":true}");
            w.send(dead.id,"{\"t\":\"action\",\"kind\":\"reload\"}");
            w.tick();
            assertThat(dead.x).isEqualTo(x);assertThat(dead.z).isEqualTo(z);assertThat(dead.alive).isFalse();assertThat(dead.fire).isFalse();
        }
    }

    // ---- D-7 카운트다운 중 끊김 ----

    @Test void d07_disconnectDuringCountdownReturnsToWaitingAndAbortsAsCountdownCancel()throws Exception{
        BattleStore store=mock(BattleStore.class);BattleService service=new BattleService(store,mapper);
        try{
            BattleMatch r=new BattleMatch(0,new Random(3));
            for(int i=0;i<4;i++){UUID id=UUID.randomUUID();r.join(id,"p",mapper.readTree("{}"),null,0);r.attach(id,"c"+i,0);}
            service.rooms.put(r.id,r);
            var start=service.start(r,0);
            await(()->{service.tickAt(100);return start.isDone();});
            assertThat(r.phase).isEqualTo("countdown");
            var leaver=fighters(r).getFirst();r.detach(leaver.id,leaver.socket,200);
            service.tickAt(200);assertThat(r.phase).isEqualTo("waiting");
            verify(store,timeout(3_000)).aborted(r.id,BattleStore.COUNTDOWN_CANCEL);
            verify(store,never()).aborted(eq(r.id),eq(BattleStore.ALL_LEFT));verify(store,never()).finishedSnapshot(any());
        }finally{service.close();}
    }

    // ---- D-8 끝난 순간 서버 종료 ----

    @Test void d08_serverStopWhileSavingTheResultDrainsTheOneTransaction()throws Exception{
        var r=room("solo");var ps=fighters(r);for(int i=1;i<4;i++)r.hurt(ps.get(i),100,ps.getFirst());r.resolveDeaths(r.lastStep);
        var w=new Wire(r);var entered=new CountDownLatch(1);
        doAnswer(call->{entered.countDown();Thread.sleep(200);return null;}).when(w.store).finishedSnapshot(any());
        w.tick();assertThat(entered.await(3,TimeUnit.SECONDS)).isTrue();
        w.close();
        verify(w.store,times(1)).finishedSnapshot(any());verify(w.store,never()).aborted(any(),any());
    }
    @Test void d08_serverStopBeforeTheResultIsQueuedSavesNothing(){
        var r=room("solo");var ps=fighters(r);for(int i=1;i<4;i++)r.hurt(ps.get(i),100,ps.getFirst());r.resolveDeaths(r.lastStep);
        var w=new Wire(r);w.close();w.tick();
        // 시작 기록은 playing 으로 남고 다음 기동의 abortPreviousRun 이 aborted · server_stop 으로 바꾼다 (BattlePostgresTest)
        verify(w.store,never()).finishedSnapshot(any());
    }

    // ---- D-9 강제 종료 순간 자연 종료: BattleAdminServiceTest · BattleAdminPostgresTest (먼저 잡은 쪽만) ----

    @Test void d09_adminEndedMatchThenEveryoneLeavingIsNotReAbortedAsAllLeft()throws Exception{
        var r=room("solo");
        try(var w=new Wire(r)){
            w.service.adminEnd(r.id,UUID.randomUUID(),"테스트 강제 종료","127.0.0.1","req",r.lastStep);
            for(var p:fighters(r))r.leave(p.id,r.lastStep);
            assertThat(r.endReason).isEqualTo("admin");
            w.tick();w.tick();
            verify(w.store,never()).aborted(any(),any());verify(w.store,never()).finishedSnapshot(any());
        }
    }

    // ---- D-10 다시 붙은 뒤 예전 소켓의 늦은 메시지 ----

    @Test void d10_lateMessagesAndCloseFromTheOldSocketAreIgnoredAfterReconnect()throws Exception{
        var r=room("solo");var p=fighters(r).getFirst();
        try(var w=new Wire(r)){
            String old=w.socket.get(p.id);w.connect(p.id);String fresh=w.socket.get(p.id);
            assertThat(w.service.connections).doesNotContainKey(old).containsKey(fresh);
            long seq=p.lastSeq;
            w.send(old,"{\"t\":\"input\",\"seq\":"+(seq+9)+",\"x\":1,\"z\":0,\"yaw\":0,\"pitch\":0,\"fire\":true}");
            w.send(old,"{\"t\":\"leave\"}");
            assertThat(p.lastSeq).isEqualTo(seq);assertThat(p.left).isFalse();assertThat(w.service.membership).containsEntry(p.id,r.id);
            w.service.detach(old); // 예전 소켓의 늦은 close
            assertThat(p.socket).isEqualTo(fresh);assertThat(p.connected()).isTrue();
            w.send(fresh,"{\"t\":\"input\",\"seq\":"+(seq+1)+",\"x\":1,\"z\":0,\"yaw\":0,\"pitch\":0}");assertThat(p.lastSeq).isEqualTo(seq+1);
        }
    }
}
