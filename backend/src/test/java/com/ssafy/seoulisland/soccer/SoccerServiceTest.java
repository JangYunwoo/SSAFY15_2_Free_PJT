package com.ssafy.seoulisland.soccer;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.net.URI;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.web.socket.*;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import tools.jackson.databind.json.JsonMapper;

class SoccerServiceTest {
    final JsonMapper mapper=JsonMapper.builder().build();final SoccerService service=new SoccerService(mapper);
    PlayerPrincipal player(){return new PlayerPrincipal(UUID.randomUUID(),UUID.randomUUID(),"축구 주민");}
    WebSocketSession socket(String id,PlayerPrincipal p,UUID room){var s=mock(WebSocketSession.class);when(s.getId()).thenReturn(id);when(s.isOpen()).thenReturn(true);when(s.getUri()).thenReturn(URI.create("ws://localhost/ws/soccer/"+room));if(p!=null)when(s.getPrincipal()).thenReturn(UsernamePasswordAuthenticationToken.authenticated(p,null,List.of()));return s;}
    @Test void retryDoesNotDuplicateRoomAndStaleLeaveDoesNotRemoveNewMembership(){
        var p=player();UUID first=(UUID)service.create(p,"첫 방",2,null).get("id");service.create(p,"재시도",2,null);assertThat(service.rooms).hasSize(1);service.leave(p.playerId(),first);UUID second=(UUID)service.create(p,"다음 방",2,null).get("id");service.leave(p.playerId(),first);assertThat(service.membership.get(p.playerId())).isEqualTo(second);
    }
    @Test void capacityOneRoomPerPlayerAndNoMidgameJoinAreEnforced(){
        var a=player();var b=player();var c=player();UUID id=(UUID)service.create(a,"두 명",2,null).get("id");service.join(b,id,null);service.join(b,id,null);assertThat(service.room(id).players).hasSize(2);
        assertThatThrownBy(()->service.join(c,id,null)).isInstanceOf(IllegalArgumentException.class);
        UUID other=(UUID)service.create(c,"다른 방",2,null).get("id");assertThatThrownBy(()->service.join(b,other,null)).isInstanceOf(IllegalArgumentException.class);
    }
    @Test void anonymousAndNonMembersCannotAttachAndDuplicateSocketsAreReplaced() throws Exception {
        var a=player();UUID id=(UUID)service.create(a,"연결",2,null).get("id");var handler=new SoccerSocket(service,mapper);
        var anon=socket("anon",null,id);handler.afterConnectionEstablished(anon);verify(anon).close(argThat(s->s.getCode()==4401));
        var stranger=socket("other",player(),id);handler.afterConnectionEstablished(stranger);verify(stranger).close(argThat(s->s.getCode()==4403));
        var old=socket("old",a,id);service.attach(id,a,old);service.attach(id,a,socket("new",a,id));verify(old).close(argThat(s->s.getCode()==4009));assertThat(service.connections).containsOnlyKeys("new");service.detach("old");assertThat(service.room(id).member(a.playerId()).socket).isEqualTo("new");
    }
    @Test void onlySocketOwnerCanReadyMoveAndShootEvenWithForgedPayloadIdentity(){
        var a=player();var b=player();UUID id=(UUID)service.create(a,"테스트",2,null).get("id");service.join(b,id,null);service.attach(id,a,socket("a",a,id));service.attach(id,b,socket("b",b,id));
        service.receive("a",mapper.createObjectNode().put("t","ready").put("ready",true).put("playerId",b.playerId().toString()));assertThat(service.room(id).member(a.playerId()).ready).isTrue();assertThat(service.room(id).member(b.playerId()).ready).isFalse();
        service.receive("b",mapper.createObjectNode().put("t","ready").put("ready",true));service.receive("a",mapper.createObjectNode().put("t","start"));var room=service.room(id);synchronized(room){room.startsAt=System.currentTimeMillis()-1;room.pauseUntil=0;room.tick(System.currentTimeMillis());}
        service.receive("a",mapper.createObjectNode().put("t","input").put("x",9999).put("z",0).put("seq",1).put("blue",999).put("playerId",b.playerId().toString()));
        assertThat(room.member(a.playerId()).mx).isEqualTo(1);assertThat(room.member(b.playerId()).mx).isZero();assertThat(room.blue).isZero();
    }
    @Test void disconnectedExpiredMembersAndEmptyRoomsAreCleanedUp(){
        var a=player();UUID id=(UUID)service.create(a,"빈 방",2,null).get("id");service.room(id).member(a.playerId()).detachedAt=System.currentTimeMillis()-31_000;service.tick();assertThat(service.rooms).isEmpty();assertThat(service.membership).isEmpty();
    }
}
