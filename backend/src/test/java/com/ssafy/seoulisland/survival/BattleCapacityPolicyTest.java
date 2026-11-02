package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;
import java.util.*;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.web.socket.WebSocketSession;
import tools.jackson.databind.json.JsonMapper;

class BattleCapacityPolicyTest {
    final JsonMapper mapper=new JsonMapper();
    final BattleStore store=mock(BattleStore.class);
    final BattleService service=new BattleService(store,mapper);

    @AfterEach void close(){service.close();}

    BattleMatch room(int one,int two){
        long now=System.currentTimeMillis();BattleMatch room=new BattleMatch(now,new Random(one*10L+two));room.gameMode="team";
        for(int i=0;i<one+two;i++)room.join(UUID.randomUUID(),"p"+i,mapper.readTree("{}"),null,now);
        int index=0;for(BattleMatch.Fighter player:room.players.values())player.team=index++<one?1:2;
        return room;
    }

    PlayerPrincipal player(){
        PlayerPrincipal player=new PlayerPrincipal(UUID.randomUUID(),UUID.randomUUID(),"capacity");
        when(store.bank(player.playerId())).thenReturn(mapper.readTree("{}"));return player;
    }

    @Test void arenaTotalWithOtherGamesBlocksNewBattleRoomsWithRoomsFull(){
        // 1번 추가할 일 1: arena 합계 = 배틀로얄 + 축구 + 서바이벌 + 오리배
        var cap=new com.ssafy.seoulisland.game.room.ServerCapacity();
        java.util.concurrent.atomic.AtomicInteger soccer=new java.util.concurrent.atomic.AtomicInteger();
        cap.register("soccer",soccer::get);service.capacity(cap);
        for(int i=0;i<4;i++){BattleMatch room=room(4,4);service.rooms.put(room.id,room);}
        assertThat(cap.used(com.ssafy.seoulisland.game.room.ServerCapacity.ARENA)).isEqualTo(1_444);
        soccer.set(30*54); // 축구 방 30개
        assertThatThrownBy(()->service.create(player(),null,"full","public","team"))
            .isInstanceOfSatisfying(ApiProblem.class,error->{assertThat(error.code()).isEqualTo("SERVER_ROOMS_FULL");assertThat(error.getMessage()).contains("지금 방이 꽉 찼어요");});
        BattleMatch target=room(3,4);service.rooms.put(target.id,target);
        assertThatThrownBy(()->service.join(player(),target.id,null))
            .isInstanceOfSatisfying(ApiProblem.class,error->assertThat(error.code()).isEqualTo("SERVER_ROOMS_FULL"));
        service.rooms.remove(target.id);
        soccer.set(0); // 축구 방이 끝나면 다시 열 수 있다
        assertThat(service.create(player(),null,"ok","public","team")).isNotNull();
    }

    @Test void exactTeamShapesUseMeasuredProductionWeights(){
        assertThat(BattleCapacityPolicy.roomWeight(room(1,1))).isEqualTo(54);
        assertThat(BattleCapacityPolicy.roomWeight(room(1,7))).isEqualTo(406);
        assertThat(BattleCapacityPolicy.roomWeight(room(4,4))).isEqualTo(361);
    }

    @Test void sixBalancedEightPlayerRoomsFitButAnotherLobbyWaits(){
        for(int i=0;i<6;i++){BattleMatch room=room(4,4);service.rooms.put(room.id,room);}
        assertThat(BattleCapacityPolicy.score(service.rooms.values())).isEqualTo(2_166);
        assertThatThrownBy(()->service.create(player(),null,"overflow","public","team"))
            .isInstanceOfSatisfying(ApiProblem.class,error->{assertThat(error.code()).isEqualTo("BATTLE_BUSY");assertThat(error.getMessage()).contains("안정 경기 슬롯");});
    }

    @Test void measuredMixedBoundaryRejectsTheNextRoom(){
        for(int i=0;i<10;i++){BattleMatch room=room(1,1);service.rooms.put(room.id,room);}
        for(int i=0;i<4;i++){BattleMatch room=room(1,7);service.rooms.put(room.id,room);}
        assertThat(BattleCapacityPolicy.score(service.rooms.values())).isEqualTo(2_164);
        assertThat(BattleCapacityPolicy.canCreate(service.rooms.values(),1)).isFalse();
        assertThatThrownBy(()->service.queue(player(),null)).isInstanceOfSatisfying(ApiProblem.class,error->assertThat(error.code()).isEqualTo("BATTLE_BUSY"));
    }

    @Test void joiningAnExistingRoomRejectsAnUnsafeProjection(){
        for(int i=0;i<4;i++){BattleMatch room=room(4,4);service.rooms.put(room.id,room);}
        BattleMatch large=room(1,7);service.rooms.put(large.id,large);BattleMatch target=room(3,4);service.rooms.put(target.id,target);
        assertThat(BattleCapacityPolicy.score(service.rooms.values())).isEqualTo(2_153);
        assertThatThrownBy(()->service.join(player(),target.id,null)).isInstanceOfSatisfying(ApiProblem.class,error->assertThat(error.code()).isEqualTo("BATTLE_BUSY"));
    }

    @Test void practiceCreationReservesBotsAndRejectsAnUnsafeProjection(){
        for(int i=0;i<5;i++){BattleMatch room=room(1,7);service.rooms.put(room.id,room);}
        assertThatThrownBy(()->service.practice(player(),null)).isInstanceOfSatisfying(ApiProblem.class,error->assertThat(error.code()).isEqualTo("BATTLE_BUSY"));
    }

    @Test void teamChangeAllowsSafeProjectionAndRejectsUnsafeProjection(){
        List<BattleMatch> rooms=new ArrayList<>();for(int i=0;i<6;i++)rooms.add(room(4,4));
        BattleMatch target=rooms.getFirst();List<BattleMatch.Fighter> teamTwo=target.players.values().stream().filter(player->player.team==2).toList();
        assertThat(BattleCapacityPolicy.canChangeTeam(rooms,target,teamTwo.get(0).id,1)).isTrue();teamTwo.get(0).team=1;
        assertThat(BattleCapacityPolicy.canChangeTeam(rooms,target,teamTwo.get(1).id,1)).isTrue();teamTwo.get(1).team=1;
        assertThat(BattleCapacityPolicy.canChangeTeam(rooms,target,teamTwo.get(2).id,1)).isFalse();
    }

    @Test void websocketTeamChangesStopBeforeTheyExceedTheEnvelope(){
        List<BattleMatch> rooms=new ArrayList<>();for(int i=0;i<6;i++){BattleMatch room=room(4,4);rooms.add(room);service.rooms.put(room.id,room);}
        BattleMatch target=rooms.getFirst();List<BattleMatch.Fighter> movers=target.players.values().stream().filter(player->player.team==2).limit(3).toList();
        for(int i=0;i<movers.size();i++){
            BattleMatch.Fighter mover=movers.get(i);service.membership.put(mover.id,target.id);WebSocketSession socket=mock(WebSocketSession.class);
            when(socket.getId()).thenReturn("capacity-team-"+i);when(socket.isOpen()).thenReturn(true);
            service.attach(target.id,new PlayerPrincipal(mover.id,mover.id,mover.name),socket);
        }
        service.receive("capacity-team-0",mapper.readTree("{\"t\":\"team\",\"team\":1}"));
        service.receive("capacity-team-1",mapper.readTree("{\"t\":\"team\",\"team\":1}"));
        service.receive("capacity-team-2",mapper.readTree("{\"t\":\"team\",\"team\":1}"));
        assertThat(movers).extracting(player->player.team).containsExactly(1,1,2);
    }

    @Test void practiceBotsReserveAFullEightPlayerEnvelopeAndFinishedRoomsReleaseIt(){
        BattleMatch practice=new BattleMatch(1_000,new Random(9));practice.join(UUID.randomUUID(),"human",mapper.readTree("{}"),null,1_000);practice.addPracticeBots(1_000);
        assertThat(BattleCapacityPolicy.roomWeight(practice)).isEqualTo(406);
        practice.phase="finished";assertThat(BattleCapacityPolicy.roomWeight(practice)).isZero();
    }
}
