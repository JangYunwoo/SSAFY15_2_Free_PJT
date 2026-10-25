package com.ssafy.seoulisland.duckboat;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.net.URI;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.web.socket.*;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import tools.jackson.databind.json.JsonMapper;

class DuckboatServiceTest {
    final JsonMapper mapper=JsonMapper.builder().build();final DuckboatService service=new DuckboatService(mapper);
    PlayerPrincipal player(){return new PlayerPrincipal(UUID.randomUUID(),UUID.randomUUID(),"오리 주민");}
    WebSocketSession socket(String id,PlayerPrincipal p,UUID room){var s=mock(WebSocketSession.class);when(s.getId()).thenReturn(id);when(s.isOpen()).thenReturn(true);when(s.getUri()).thenReturn(URI.create("ws://localhost/ws/duckboat/"+room));if(p!=null)when(s.getPrincipal()).thenReturn(UsernamePasswordAuthenticationToken.authenticated(p,null,List.of()));return s;}

    @Test void quickJoinFillsTheBusiestWaitingRoomThenOpensANewOne(){
        var a=player();var b=player();UUID first=(UUID)service.quick(a,null).get("id");
        assertThat(service.quick(b,null).get("id")).isEqualTo(first);assertThat(service.quick(b,null).get("id")).isEqualTo(first); // 다시 눌러도 같은 방
        UUID lonely=(UUID)service.create(player(),"혼자 방",null).get("id");
        assertThat(service.quick(player(),null).get("id")).isEqualTo(first); // 사람이 더 많은 방으로
        for(int i=0;i<3;i++)service.quick(player(),null);assertThat(service.room(first).active()).hasSize(6);
        assertThat(service.quick(player(),null).get("id")).isEqualTo(lonely);
        service.room(lonely).start(service.room(lonely).host,System.currentTimeMillis());
        assertThat(service.quick(player(),null).get("id")).isNotIn(first,lonely); // 출발한 방엔 안 들어감
    }
    @Test void onePlayerOneRoomAndRetriesDoNotDuplicate(){
        var a=player();UUID id=(UUID)service.create(a,"첫 방",null).get("id");service.create(a,"재시도",null);assertThat(service.rooms).hasSize(1);
        UUID other=(UUID)service.create(player(),"다른 방",null).get("id");assertThatThrownBy(()->service.join(a,other,null)).isInstanceOf(IllegalArgumentException.class);
        service.leave(a.playerId(),id);assertThat(service.membership).doesNotContainKey(a.playerId());
    }
    @Test void anonymousAndStrangersCannotAttachAndANewWindowReplacesTheOld() throws Exception {
        var a=player();UUID id=(UUID)service.create(a,"연결",null).get("id");var handler=new DuckboatSocket(service,mapper);
        var anon=socket("anon",null,id);handler.afterConnectionEstablished(anon);verify(anon).close(argThat(s->s.getCode()==4401));
        var stranger=socket("x",player(),id);handler.afterConnectionEstablished(stranger);verify(stranger).close(argThat(s->s.getCode()==4403));
        var old=socket("old",a,id);service.attach(id,a,old);service.attach(id,a,socket("new",a,id));verify(old).close(argThat(s->s.getCode()==4009));assertThat(service.connections).containsOnlyKeys("new");
    }
    @Test void tapsMoveOnlyTheSocketOwnersBoatEvenWithForgedIds(){
        var a=player();var b=player();UUID id=(UUID)service.create(a,"테스트",null).get("id");service.join(b,id,null);service.attach(id,a,socket("a",a,id));service.attach(id,b,socket("b",b,id));
        service.receive("b",mapper.createObjectNode().put("t","start"));assertThat(service.room(id).phase).isEqualTo("waiting"); // 방장만
        service.receive("a",mapper.createObjectNode().put("t","start"));var room=service.room(id);
        synchronized(room){room.startsAt=System.currentTimeMillis()-1;room.tick(System.currentTimeMillis());}
        service.receive("a",mapper.createObjectNode().put("t","tap").put("seq",1).put("playerId",b.playerId().toString()).put("boat",1));
        service.receive("a",mapper.createObjectNode().put("t","steer").put("dir",-1).put("boat",1));
        synchronized(room){var mine=room.race.boats.get(room.players.get(a.playerId()).boat);var theirs=room.race.boats.get(room.players.get(b.playerId()).boat);
            assertThat(mine.taps).hasSize(1);assertThat(mine.steer).isEqualTo(-1);assertThat(theirs.taps).isEmpty();assertThat(theirs.steer).isZero();}
    }
    @Test void abandonedWaitingRoomsAreCleanedUp(){
        var a=player();UUID id=(UUID)service.create(a,"빈 방",null).get("id");service.room(id).players.get(a.playerId()).detachedAt=System.currentTimeMillis()-31_000;service.tick();
        assertThat(service.rooms).isEmpty();assertThat(service.membership).isEmpty();
    }
}
