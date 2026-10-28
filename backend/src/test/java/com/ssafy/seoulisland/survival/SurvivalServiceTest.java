package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.net.URI;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.web.socket.*;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

class SurvivalServiceTest {
    @Test void privateSoloRoomIsNotListedAndCannotBeJoinedByAnotherPlayer(){
        var me=player();UUID id=(UUID)service.solo(me,art(),null).get("id");
        assertThat(service.list()).isEmpty();assertThat(service.room(id).solo).isTrue();
        assertThatThrownBy(()->service.join(player(),id,art(),null)).isInstanceOf(IllegalArgumentException.class);
    }
    final JsonMapper mapper=JsonMapper.builder().build();
    final SurvivalService service=new SurvivalService(mapper);
    PlayerPrincipal player(){return new PlayerPrincipal(UUID.randomUUID(),UUID.randomUUID(),"테스터");}
    ObjectNode art(){
        ObjectNode art=mapper.createObjectNode();var pixels=art.putArray("pixels");
        for(int i=0;i<64*40*4;i++)pixels.add(i%4==3&&i<100?255:0);
        art.putObject("grip").put("x",.2).put("y",.5);art.putObject("muzzle").put("x",.8).put("y",.5);return art;
    }
    @Test void oneRoomPerPlayerAndOldLeaveCannotRemoveNewRoom(){
        var p=player();var first=service.create(p,"첫 방",4,art(),null);UUID old=(UUID)first.get("id");
        assertThatThrownBy(()->service.create(p,"중복 방",4,art(),null)).isInstanceOf(ApiProblem.class);
        service.leave(p.playerId(),old);var second=service.create(p,"새 방",2,art(),null);service.leave(p.playerId(),old);
        assertThat(service.me(p.playerId()).get("id")).isEqualTo(second.get("id"));
    }
    @Test void roomCapacityAndSameMemberJoinAreEnforced(){
        var a=player();var b=player();var c=player();UUID id=(UUID)service.create(a,"두 명",2,art(),null).get("id");
        service.join(b,id,art(),null);service.join(b,id,art(),null);
        assertThat(service.room(id).players).hasSize(2);assertThatThrownBy(()->service.join(c,id,art(),null)).isInstanceOf(IllegalArgumentException.class);
    }
    @Test void sixPlayersCanStartAndSeventhCannotJoin() {
        var host=player();UUID id=(UUID)service.create(host,"6인 협동",null,art(),null).get("id");
        List<PlayerPrincipal> team=new ArrayList<>();team.add(host);
        for(int n=1;n<6;n++){var p=player();team.add(p);service.join(p,id,art(),null);}
        assertThat(service.room(id).capacity).isEqualTo(6);
        assertThatThrownBy(()->service.join(player(),id,art(),null)).isInstanceOf(IllegalArgumentException.class);
        var r=service.room(id);
        for(var p:team){r.attach(p.playerId(),p.playerId().toString(),1000);r.ready(p.playerId(),true);}
        r.start(host.playerId(),1000);r.tick(4000);
        assertThat(r.phase).isEqualTo("playing");assertThat(r.startingPlayers).isEqualTo(6);
        assertThat(r.view(host.playerId(),4000,false).get("players")).asList().hasSize(6);
        var mob=new SurvivalMatch.Mob();mob.contributors.addAll(team.stream().map(PlayerPrincipal::playerId).toList());
        r.award(mob,host.playerId(),4000);
        for(var p:team)assertThat(r.member(p.playerId()).xp).isEqualTo(2);
    }
    @Test void roomCapacityOutsideTwoToSixIsRejected() {
        for(int capacity:new int[]{1,7})assertThatThrownBy(()->service.create(player(),"방",capacity,art(),null)).isInstanceOf(IllegalArgumentException.class);
    }
    @Test void expiredUnconnectedWaitingMemberDoesNotLeaveOrphanMembership(){
        var p=player();UUID id=(UUID)service.create(p,"연결 대기",2,art(),null).get("id");
        service.room(id).member(p.playerId()).detachedAt=System.currentTimeMillis()-31_000;service.tick();
        assertThat(service.membership).doesNotContainKey(p.playerId());assertThat(service.rooms).doesNotContainKey(id);
    }
    @Test void disabledScopeMayBeBlankButEnabledScopeMustHaveInk(){
        var a=art();var scope=a.putObject("scope").put("enabled",false);var pixels=scope.putArray("pixels");for(int i=0;i<64*40*4;i++)pixels.add(0);
        SurvivalService.validateArt(a);scope.put("enabled",true);
        assertThatThrownBy(()->SurvivalService.validateArt(a)).isInstanceOf(IllegalArgumentException.class);
    }
    @Test void malformedArtAndScopeBodyAreRejectedBeforeBroadcast(){
        var a=art();((tools.jackson.databind.node.ArrayNode)a.get("pixels")).set(0,mapper.getNodeFactory().numberNode(4294967296L));
        assertThatThrownBy(()->SurvivalService.validateArt(a)).isInstanceOf(IllegalArgumentException.class);
        var invalid=art();var scope=invalid.putObject("scope").put("enabled",false);scope.set("pixels",art().get("pixels"));scope.putArray("bodyPixels").add(0);
        assertThatThrownBy(()->SurvivalService.validateArt(invalid)).isInstanceOf(IllegalArgumentException.class);
    }
    WebSocketSession socket(String id,PlayerPrincipal p,UUID room) {
        var s=mock(WebSocketSession.class);when(s.getId()).thenReturn(id);when(s.isOpen()).thenReturn(true);when(s.getUri()).thenReturn(URI.create("ws://localhost/ws/survival/"+room));
        if(p!=null)when(s.getPrincipal()).thenReturn(UsernamePasswordAuthenticationToken.authenticated(p,null,List.of()));return s;
    }
    @Test void anonymousAndNonMemberCannotAttach() throws Exception {
        var p=player();UUID room=(UUID)service.create(p,"방",4,art(),null).get("id");var handler=new SurvivalSocket(service,mapper);
        var anon=socket("anon",null,room);handler.afterConnectionEstablished(anon);verify(anon).close(argThat(status->status.getCode()==4401));
        var stranger=socket("other",player(),room);handler.afterConnectionEstablished(stranger);verify(stranger).close(argThat(status->status.getCode()==4403));assertThat(service.connections).isEmpty();
    }
    @Test void websocketUsesAuthenticatedMemberAndIgnoresPayloadIdentity() throws Exception {
        var a=player();var b=player();UUID room=(UUID)service.create(a,"방",4,art(),null).get("id");service.join(b,room,art(),null);
        var socket=socket("a",a,room);service.attach(room,a,socket);
        service.receive("a",mapper.createObjectNode().put("t","ready").put("ready",true).put("playerId",b.playerId().toString()));
        assertThat(service.room(room).member(a.playerId()).ready).isTrue();assertThat(service.room(room).member(b.playerId()).ready).isFalse();verify(socket,atLeastOnce()).sendMessage(any(TextMessage.class));
    }
    @Test void clientCannotForgeRarityEvenWhenItKnowsAnIssuedCardId(){
        var a=player();UUID id=(UUID)service.create(a,"방",2,art(),null).get("id");service.attach(id,a,socket("a",a,id));
        var p=service.room(id).member(a.playerId());p.pending=1;p.upgradeUntil=System.currentTimeMillis()+8_000;
        p.offers=List.of(new SurvivalRewards.Card("issued","power","common",2));
        service.receive("a",mapper.createObjectNode().put("t","upgrade").put("rewardId","issued").put("rarity","legendary").put("kind","power"));
        assertThat(p.damage).isEqualTo(1.22);assertThat(p.pending).isZero();
    }
}
