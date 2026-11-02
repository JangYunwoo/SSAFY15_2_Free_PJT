package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.util.*;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

class BattleLobbyTest {
    final JsonMapper mapper=new JsonMapper();
    final BattleStore store=mock(BattleStore.class);
    final BattleService service=new BattleService(store,mapper);
    @AfterEach void close(){service.close();}
    PlayerPrincipal player(){var p=new PlayerPrincipal(UUID.randomUUID(),UUID.randomUUID(),"참가자");when(store.bank(p.playerId())).thenReturn(mapper.readTree("{}"));return p;}
    BattleMatch create(PlayerPrincipal host,String visibility){return service.room(UUID.fromString(mapper.valueToTree(service.create(host,null,"같이 한 판",visibility)).path("id").asText()));}
    @Test void privateCodeRoomsStayOutOfDirectoryAndQuickQueue(){
        var host=player();var room=create(host,"private");
        assertThat(room.joinCode).matches("[A-HJ-NP-Z2-9]{6}");assertThat(service.list()).isEmpty();
        assertThatThrownBy(()->service.join(player(),room.id,null)).hasMessageContaining("참가 코드");
        var peer=player();JsonNode joined=mapper.valueToTree(service.joinCode(peer," "+room.joinCode.toLowerCase(Locale.ROOT)+" ",null));
        assertThat(joined.path("id").asText()).isEqualTo(room.id.toString());assertThat(joined.path("joinCode").asText()).isEqualTo(room.joinCode);
        JsonNode queue=mapper.valueToTree(service.queue(player(),null));assertThat(queue.path("id").asText()).isNotEqualTo(room.id.toString());
        assertThat(queue.path("lobbyMode").asText()).isEqualTo("queue");
    }
    @Test void publicDirectoryExposesUsefulLobbyStateWithoutCodes(){
        var host=player();var r=create(host,"public");r.attach(host.playerId(),"host",System.currentTimeMillis());r.ready(host.playerId(),true);
        JsonNode row=mapper.valueToTree(service.list().getFirst());
        assertThat(row.path("roomName").asText()).isEqualTo("같이 한 판");assertThat(row.path("readyCount").asInt()).isEqualTo(1);
        assertThat(row.path("connectedCount").asInt()).isEqualTo(1);assertThat(row.path("minPlayers").asInt()).isEqualTo(2);assertThat(row.path("maxPlayers").asInt()).isEqualTo(8);assertThat(row.has("joinCode")).isFalse();
    }
    @Test void customRequiresEveryPlayersReadinessAndNeverAutoStarts()throws Exception{
        var host=player();var r=create(host,"public");long now=System.currentTimeMillis();
        for(int i=0;i<3;i++)service.join(player(),r.id,null);
        for(var p:r.players.values()){r.attach(p.id,"s"+p.id,now);r.ready(p.id,true);}
        assertThat(r.canStart()).isTrue();r.lastStep=now-100_000;service.tick();assertThat(r.phase).isEqualTo("waiting");
        var peer=r.players.values().stream().filter(p->!p.id.equals(host.playerId())).findFirst().orElseThrow();r.ready(peer.id,false);
        assertThat(r.canStart()).isFalse();assertThatThrownBy(()->service.start(r,now)).hasMessageContaining("준비");
        r.ready(peer.id,true);var started=service.start(r,now);
        long deadline=System.nanoTime()+java.util.concurrent.TimeUnit.SECONDS.toNanos(3);
        while(!started.isDone()&&System.nanoTime()<deadline){service.tickAt(now);Thread.sleep(1);}
        started.get(1,java.util.concurrent.TimeUnit.SECONDS);assertThat(r.phase).isEqualTo("countdown");verify(store).startedSnapshot(BattleStore.startOf(r));
        assertThatThrownBy(()->r.ready(peer.id,false)).hasMessageContaining("대기실");
        assertThatThrownBy(()->service.join(player(),r.id,null)).hasMessageContaining("이미 시작");
        assertThatThrownBy(()->service.joinCode(player(),r.joinCode,null)).hasMessageContaining("이미 시작");
    }
    @Test void disconnectDuringCountdownCancelsAndReconnectNeedsReadyAgain(){
        var host=player();var r=create(host,"public");long now=System.currentTimeMillis();
        for(int i=0;i<4;i++)service.join(player(),r.id,null);
        for(var p:r.players.values()){r.attach(p.id,"s"+p.id,now);r.ready(p.id,true);}r.start(now);
        var peer=r.players.values().stream().filter(p->!p.id.equals(host.playerId())).findFirst().orElseThrow();String old=peer.socket;
        r.detach(peer.id,old,now+50);r.tick(now+100);assertThat(r.phase).isEqualTo("waiting");assertThat(r.loot).isEmpty();
        r.attach(peer.id,"replacement",now+150);assertThat(peer.ready).isFalse();assertThat(r.canStart()).isFalse();
        assertThat(mapper.valueToTree(service.mine(peer.id)).path("id").asText()).isEqualTo(r.id.toString());
    }
    @Test void anOldCustomLobbyStillRequiresTheHostsExplicitStart(){
        long now=System.currentTimeMillis();var r=new BattleMatch(now-60_000,new Random(31));r.manualStart=true;r.lobbyMode="custom";service.rooms.put(r.id,r);
        for(int i=0;i<4;i++){var p=player();r.join(p.playerId(),p.nickname(),mapper.readTree("{}"),null,now);r.attach(p.playerId(),"old-room-"+i,now);r.ready(p.playerId(),true);}
        assertThat(r.canStart()).isTrue();service.tick();assertThat(r.phase).isEqualTo("waiting");verify(store,never()).startedSnapshot(any());
    }
    @Test void quickQueueStartsOnlyWhenTwoPlayersAreReadyAndTheHostRequestsIt()throws Exception{
        long now=System.currentTimeMillis();var host=player();var peer=player();service.queue(host,null);var r=service.room(service.membership.get(host.playerId()));service.queue(peer,null);
        assertThat(r.gameMode).isEqualTo("team");assertThat(r.member(host.playerId()).team).isEqualTo(1);assertThat(r.member(peer.playerId()).team).isEqualTo(2);
        r.attach(host.playerId(),"host",now);r.attach(peer.playerId(),"peer",now);assertThat(r.canStart()).isFalse();
        r.ready(host.playerId(),true);r.ready(peer.playerId(),true);assertThat(r.canStart()).isTrue();
        service.tickAt(now+60_000);assertThat(r.phase).isEqualTo("waiting");verify(store,never()).startedSnapshot(any());
        var started=service.start(r,now+60_001);long deadline=System.nanoTime()+java.util.concurrent.TimeUnit.SECONDS.toNanos(3);
        while(!started.isDone()&&System.nanoTime()<deadline){service.tickAt(now+60_001);Thread.sleep(1);}
        started.get(1,java.util.concurrent.TimeUnit.SECONDS);assertThat(r.phase).isEqualTo("countdown");
    }
    @Test void hostLeavesTransfersAuthorityAndOnePlayerCannotJoinTwoLiveRooms(){
        var host=player();var first=create(host,"public");var peer=player();service.join(peer,first.id,null);
        assertThatThrownBy(()->service.create(peer,null,"다른 방","public")).hasMessageContaining("현재 방");
        service.leave(host.playerId(),first.id);assertThat(first.host).isEqualTo(peer.playerId());
        assertThat(first.players).hasSize(1);assertThat(service.membership).doesNotContainKey(host.playerId());
        first.detach(peer.playerId(),peer.playerId().toString(),System.currentTimeMillis());
    }
    @Test void disconnectedHostTransfersToConnectedPeerAndStaleSocketCannotDetachReplacement(){
        var host=player();var r=create(host,"public");var peer=player();var third=player();service.join(peer,r.id,null);service.join(third,r.id,null);long now=System.currentTimeMillis();
        r.attach(host.playerId(),"old-host",now);r.attach(peer.playerId(),"peer",now);r.attach(third.playerId(),"third",now);r.ready(host.playerId(),true);
        r.detach(host.playerId(),"old-host",now+10);assertThat(r.host).isEqualTo(peer.playerId());assertThat(r.member(host.playerId()).ready).isFalse();
        r.attach(host.playerId(),"replacement",now+20);r.detach(host.playerId(),"old-host",now+30);assertThat(r.member(host.playerId()).connected()).isTrue();
        service.leave(third.playerId(),r.id);assertThat(r.host).isEqualTo(peer.playerId());
    }
    @Test void roomNameCapacityAndExpiredReconnectAreValidated(){
        var host=player();assertThatThrownBy(()->service.create(host,null," ","public")).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(()->service.create(host,null,"a".repeat(33),"public")).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(()->service.create(host,null,"방","unknown")).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(()->service.create(host,null,"방","public","spectator")).isInstanceOf(IllegalArgumentException.class);
        var r=create(host,"public");for(int i=0;i<7;i++)service.join(player(),r.id,null);
        assertThatThrownBy(()->service.join(player(),r.id,null)).hasMessageContaining("참가할 수 없는");
        var p=r.member(host.playerId());p.detachedAt=System.currentTimeMillis()-30_001;
        assertThatThrownBy(()->r.attach(p.id,"late",System.currentTimeMillis())).hasMessageContaining("재접속 시간");
    }
    @Test void customTeamRoomBalancesServerAssignedTeamsAndPublishesTheMode(){
        var host=player();JsonNode created=mapper.valueToTree(service.create(host,null,"두 팀 한 판","public","team"));var r=service.room(UUID.fromString(created.path("id").asText()));
        for(int i=0;i<4;i++)service.join(player(),r.id,null);
        assertThat(r.players.values().stream().filter(p->p.team==1).count()).isEqualTo(3);assertThat(r.players.values().stream().filter(p->p.team==2).count()).isEqualTo(2);
        assertThat(created.path("gameMode").asText()).isEqualTo("team");assertThat(mapper.valueToTree(service.list().getFirst()).path("gameMode").asText()).isEqualTo("team");
    }
    @Test void playersCanChooseUnevenTeamsButBothTeamsNeedOnePlayerToStart(){
        var host=player();var r=service.room(UUID.fromString(mapper.valueToTree(service.create(host,null,"팀 선택","public","team")).path("id").asText()));long now=System.currentTimeMillis();
        var players=new ArrayList<BattleMatch.Fighter>();players.add(r.member(host.playerId()));for(int i=0;i<3;i++){var peer=player();service.join(peer,r.id,null);players.add(r.member(peer.playerId()));}
        for(var p:players){r.attach(p.id,"team-"+p.id,now);r.team(p.id,1);r.ready(p.id,true);}
        assertThat(r.canStart()).isFalse();assertThat(r.startReason()).contains("최소 1명씩");
        r.team(players.getLast().id,2);for(var p:players)r.ready(p.id,true);
        assertThat(r.canStart()).isTrue();assertThat(players.stream().filter(p->p.team==1)).hasSize(3);assertThat(players.stream().filter(p->p.team==2)).hasSize(1);
        assertThatThrownBy(()->r.team(host.playerId(),3)).hasMessageContaining("1팀 또는 2팀");
    }
}
