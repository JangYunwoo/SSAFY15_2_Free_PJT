package com.ssafy.seoulisland.coop;

import static org.assertj.core.api.Assertions.*;
import static com.ssafy.seoulisland.coop.CoopSessionTest.*;
import java.util.*;
import org.junit.jupiter.api.Test;

class CoopTeamTest {
    final UUID a=UUID.randomUUID(),b=UUID.randomUUID();
    final CoopSettings config=new CoopSettings(1,4,3000,300000,60000,600000,120000,
            3,3,100,2,4000,1.2,.5,30,60,30,180000,List.of(SITE),true);
    CoopSession waiting(){
        var s=new CoopSession(SITE,config,10000,true);s.join(a,"나",true,0,0,10000);return s;
    }
    CoopSession start(int players){
        var s=waiting();s.setReady(a,true,10000);
        for(int i=1;i<players;i++){UUID id=i==1?b:UUID.randomUUID();s.join(id,"친구",true,0,0,10000);s.setReady(id,true,10000);}
        s.tick(13000);return s;
    }
    long build(CoopSession s,long now){
        s.tick(now);fetchOne(s,a,now);fetchOne(s,a,now);var slot=slots(s,now).get(0);
        s.move(a,((Number)slot.get("x")).doubleValue(),((Number)slot.get("z")).doubleValue());
        int token=(Integer)slot.get("task");s.assembleStart(a,0,token,now+1);
        long hit=now+1+((Number)slots(s,now).get(0).get("timingMs")).longValue()/2;
        s.assembleHit(a,0,token,hit);s.tick(hit+250);return hit+250;
    }
    @Test void 혼자서는_준비해도_시작하지_않고_전원_준비해야_시작한다(){
        var s=waiting();s.setReady(a,true,10000);s.tick(13000);
        assertThat(s.status()).isEqualTo(CoopSession.Status.WAITING);
        assertThat(s.view(13000)).containsEntry("team",true).containsEntry("minPlayers",2);
        s.join(b,"친구",true,0,0,13000);s.tick(16000);assertThat(s.status()).isEqualTo(CoopSession.Status.WAITING);
        s.setReady(b,true,16000);assertThat(s.status()).isEqualTo(CoopSession.Status.READY);
        s.leave(b,CoopSession.Left.VOLUNTARY,16001);s.tick(20000);assertThat(s.status()).isEqualTo(CoopSession.Status.WAITING);
        assertThatThrownBy(()->s.selectShift(a,1,20000)).hasMessageContaining("6단계");
    }
    @Test void 인원에_맞춰_작업량이_늘고_제한시간은_십분이다(){
        for(int players:new int[]{2,3,4}){
            var s=start(players);var v=s.view(13000);
            assertThat(s.status()).isEqualTo(CoopSession.Status.PLAYING);
            assertThat(v).containsEntry("goal",players*5+1).containsEntry("endsAt",613000L);
            assertThat((List<?>)v.get("buildStages")).hasSize(6);
            if(players==4)assertThatThrownBy(()->s.join(UUID.randomUUID(),"초과",true,0,0,13000)).hasMessageContaining("이미 시작");
        }
    }
    @Test void 여섯_공정을_공유하고_재접속과_중복_행동에도_완공은_한번이다(){
        var s=start(2);long now=13000;int stale=(Integer)slots(s,now).get(0).get("task");
        for(int i=1;i<=10;i++){
            now=build(s,now+1000);var v=s.view(now);var stage=(Map<?,?>)v.get("buildStage");
            assertThat(v.get("assembled")).isEqualTo(i);
            assertThat(stage.get("index")).isEqualTo(Math.min(5,i/2));
            if(i==2){
                s.assembleStart(a,0,stale,now+1);s.assembleHit(a,0,stale,now+2);
                assertThat(s.delta()).isEqualTo(2);
                s.online(b,false,now);s.online(b,true,now+10);
                assertThat(s.view(now+10).get("buildStage")).isEqualTo(stage);
            }
        }
        assertThat(s.view(now).get("phase")).isEqualTo("ROOF");
        for(int i=0;i<2;i++){
            UUID id=i==0?a:b;var slot=slots(s,now).get(i);
            s.move(id,((Number)slot.get("x")).doubleValue(),((Number)slot.get("z")).doubleValue());
            s.assembleStart(id,i,(Integer)slot.get("task"),now);
        }
        s.tick(now+3000);assertThat(s.status()).isEqualTo(CoopSession.Status.FINISHED);
        assertThat(s.view(now+3000)).containsEntry("outcome","SUCCESS").containsEntry("assembled",11);
        assertThat(s.unpaid()).hasSize(2);
        assertThat(s.tick(now+4000)).isFalse();assertThat(s.delta()).isEqualTo(11);
        assertThat(s.construction(now+10000).get("status")).isEqualTo("IDLE");
    }
    @Test void 대기실_정원과_시간초과를_서버가_검증한다(){
        var waiting=waiting();for(int i=0;i<3;i++)waiting.join(UUID.randomUUID(),"친구",true,0,0,10000);
        assertThatThrownBy(()->waiting.join(UUID.randomUUID(),"초과",true,0,0,10000)).hasMessageContaining("꽉");
        var s=start(2);s.tick(613000);assertThat(s.view(613000).get("outcome")).isEqualTo("TIMEOUT");
        int delta=s.delta();s.assembleStart(a,0,0,613001);assertThat(s.delta()).isEqualTo(delta);
    }
}
