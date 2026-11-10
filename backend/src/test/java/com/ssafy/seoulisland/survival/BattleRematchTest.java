package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import java.util.*;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

class BattleRematchTest {
    final JsonMapper json=new JsonMapper();
    final BattleStore store=mock(BattleStore.class);
    final BattleService service=new BattleService(store,json);
    @AfterEach void close(){service.close();}
    PlayerPrincipal player(){var p=new PlayerPrincipal(UUID.randomUUID(),UUID.randomUUID(),"QA");when(store.bank(p.playerId())).thenReturn(json.readTree("{}"));return p;}
    UUID roomId(Object view){return UUID.fromString(json.valueToTree(view).required("id").asText());}
    BattleMatch match(PlayerPrincipal a,PlayerPrincipal b){
        var r=service.room(roomId(service.create(a,null,"재경기","private","team","classic")));
        service.joinCode(b,r.joinCode,null);r.phase="finished";r.endReason="last_standing";r.finishedAt=System.currentTimeMillis();
        return r;
    }
    @Test void participantsConsentIndividuallyToOneFreshPrivateLobbyWithTheSameMapAndTeams(){
        var a=player();var b=player();var r=match(a,b);
        int aTeam=r.member(a.playerId()).team,bTeam=r.member(b.playerId()).team;
        var next=service.room(roomId(service.rematch(a,r.id)));
        assertThat(next.id).isNotEqualTo(r.id);assertThat(next.phase).isEqualTo("waiting");
        assertThat(next.roomName).isEqualTo(r.roomName);assertThat(next.visibility).isEqualTo("private");assertThat(next.gameMode).isEqualTo("team");assertThat(next.fps.mapId).isEqualTo("classic");
        assertThat(next.players).hasSize(1);assertThat(roomId(service.mine(b.playerId()))).isEqualTo(r.id);
        assertThat(roomId(service.rematch(a,r.id))).isEqualTo(next.id);assertThat(next.players).hasSize(1);
        assertThat(roomId(service.rematch(b,r.id))).isEqualTo(next.id);assertThat(next.players).hasSize(2);
        assertThat(next.member(a.playerId()).team).isEqualTo(aTeam);assertThat(next.member(b.playerId()).team).isEqualTo(bTeam);
        assertThat(next.players.values()).allMatch(p->p.hp==100&&!p.ready&&p.guns[0]==null&&p.kills==0);
        assertThat(service.list()).isEmpty();
        verify(store,never()).finishedSnapshot(any());
    }
    @Test void rejectsOutsidersUnfinishedAbortedAndAlreadyLeftParticipants(){
        var a=player();var b=player();var r=match(a,b);
        assertThatThrownBy(()->service.rematch(player(),r.id)).isInstanceOf(IllegalArgumentException.class);
        r.phase="playing";assertThatThrownBy(()->service.rematch(a,r.id)).hasMessageContaining("정상 종료");
        r.phase="finished";r.endReason="server_stop";assertThatThrownBy(()->service.rematch(a,r.id)).hasMessageContaining("정상 종료");
        r.endReason="last_standing";service.leave(b.playerId(),r.id);
        assertThatThrownBy(()->service.rematch(b,r.id)).hasMessageContaining("참가했던");
        assertThat(roomId(service.mine(a.playerId()))).isEqualTo(r.id);
    }
    @Test void lateVotesCannotPullPlayersOutOfAnotherMatchOrJoinAnAlreadyStartedSuccessor(){
        var a=player();var b=player();var r=match(a,b);var next=service.room(roomId(service.rematch(a,r.id)));
        next.phase="playing";
        assertThatThrownBy(()->service.rematch(b,r.id)).hasMessageContaining("이미 시작");
        assertThat(roomId(service.mine(b.playerId()))).isEqualTo(r.id);
        assertThat(roomId(service.rematch(a,r.id))).isEqualTo(next.id);
    }
}
