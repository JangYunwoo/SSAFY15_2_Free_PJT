package com.ssafy.seoulisland.coop;

import static org.assertj.core.api.Assertions.assertThat;
import static com.ssafy.seoulisland.coop.CoopSessionTest.*;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class CoopSkillGameTest {
    final UUID a=UUID.randomUUID(),b=UUID.randomUUID();
    CoopSession game(boolean duo){
        CoopSettings config=new CoopSettings(1,4,3000,300000,60000,600000,120000,
                3,3,100,2,4000,1.2,.5,30,60,30,180000,java.util.List.of(SITE),true);
        CoopSession s=new CoopSession(SITE,config,10000);s.join(a,"나",true,0,0,10000);s.setReady(a,true,10000);
        if(duo){s.join(b,"친구",true,0,0,10000);s.setReady(b,true,10000);}
        s.tick(13000);return s;
    }
    long build(CoopSession s,long now){
        s.tick(now);fetchOne(s,a,now);fetchOne(s,a,now);
        s.move(a,-2,0);s.assembleStart(a,0,0,now+1);
        long duration=((Number)slots(s,now+1).get(0).get("timingMs")).longValue();
        long hit=now+1+duration/2;s.assembleHit(a,0,0,hit);s.tick(hit+250);return hit+250;
    }
    void joinRoof(CoopSession s,UUID who,int index,long now){
        var slot=slots(s,now).get(index);s.move(who,((Number)slot.get("x")).doubleValue(),((Number)slot.get("z")).doubleValue());
        s.assembleStart(who,index,(Integer)slot.get("task"),now);
    }
    @Test void 퍼펙트_지원은_두번까지_충전되고_지붕작업_중에만_중복없이_사용한다(){
        CoopSession s=game(false);long end=build(s,13000);
        assertThat(s.view(end).get("boostCharges")).isEqualTo(1);
        s.boost(a,end);assertThat(s.view(end).get("boostCharges")).isEqualTo(1);
        end=build(s,end+1000);assertThat(s.view(end).get("boostCharges")).isEqualTo(2);
        s.boost(a,end);assertThat(s.view(end).get("boostCharges")).isEqualTo(2); // 작업 전 사용 불가
        joinRoof(s,a,0,end);s.boost(UUID.randomUUID(),end);s.boost(a,end);s.boost(a,end+1);
        assertThat(s.view(end+1).get("boostCharges")).isEqualTo(1);
        assertThat(player(s,a).get("boostUsed")).isEqualTo(1);
        s.tick(end+2000);assertThat(s.view(end+2000).get("roofProgress")).isEqualTo(3500.0/6000);
        s.tick(end+4499);assertThat(s.status()).isEqualTo(CoopSession.Status.PLAYING);
        s.tick(end+4500);assertThat(s.status()).isEqualTo(CoopSession.Status.FINISHED);
    }
    @Test void 지원_중에도_손을_떼면_멈추고_다시_시작한_시간만_누적한다(){
        CoopSession s=game(false);long end=build(s,13000);end=build(s,end+1000);
        joinRoof(s,a,0,end);s.boost(a,end);s.tick(end+1000);s.assembleCancel(a);
        s.tick(end+3000);assertThat(s.view(end+3000).get("roofProgress")).isEqualTo(1750.0/6000);
        joinRoof(s,a,0,end+3000);s.tick(end+4000);
        assertThat(s.view(end+4000).get("roofProgress")).isEqualTo(2750.0/6000);
        s.boost(a,end+4000);s.tick(end+6000);assertThat(s.status()).isEqualTo(CoopSession.Status.FINISHED);
    }
    @Test void 튜토리얼_행동기록과_판정횟수는_재조회해도_유지된다(){
        CoopSession s=game(false);long end=build(s,13000);
        var me=player(s,a);assertThat(me.get("picked")).isEqualTo(2);assertThat(me.get("delivered")).isEqualTo(2);
        assertThat(me.get("assembled")).isEqualTo(1);assertThat(me.get("perfect")).isEqualTo(1);
        s.online(a,false,end);s.online(a,true,end+100);assertThat(player(s,a).get("perfect")).isEqualTo(1);
    }
    @Test void 지원_충전은_퍼펙트만_얻고_세번_성공해도_두개를_넘지_않는다(){
        CoopSession s=game(true);long end=13000;
        for(int i=0;i<3;i++)end=build(s,end+1000);
        assertThat(s.view(end).get("boostCharges")).isEqualTo(2);
        assertThat(player(s,a).get("perfect")).isEqualTo(3);
    }
    @Test void 퍼펙트는_빠르게_완료되고_중복_타격은_한번만_반영한다(){
        CoopSession s=game(false);fetchOne(s,a,13000);fetchOne(s,a,13000);s.move(a,-2,0);s.assembleStart(a,0,0,13001);
        s.assembleHit(a,0,0,15001);s.assembleHit(a,0,0,15002);
        assertThat(s.drain(15002)).filteredOn(o->"coop.timing".equals(o.msg().get("t"))).hasSize(1);
        s.tick(15250);assertThat(s.delta()).isZero();s.tick(15251);assertThat(s.delta()).isEqualTo(1);
    }
    @Test void 미스와_시간초과는_자재를_반환하고_다른_사람과_오래된_토큰은_판정하지_않는다(){
        CoopSession s=game(true);fetchOne(s,a,13000);fetchOne(s,a,13000);s.move(a,-2,0);s.assembleStart(a,0,0,13001);
        s.assembleHit(b,0,0,15001);s.assembleHit(a,0,99,15001);assertThat(slots(s,15001).get(0).get("hit")).isEqualTo(false);
        s.assembleHit(a,0,0,13100);assertThat(slots(s,13100).get(0).get("stock")).isEqualTo(2);
        s.assembleStart(a,0,0,14000);s.tick(18000);assertThat(s.delta()).isZero();assertThat(slots(s,18000).get(0).get("stock")).isEqualTo(2);
    }
    @Test void 굿_구간도_성공하고_퍼펙트보다_천천히_완료된다(){
        CoopSession s=game(false);fetchOne(s,a,13000);fetchOne(s,a,13000);s.move(a,-2,0);s.assembleStart(a,0,0,13001);
        s.assembleHit(a,0,0,14001);assertThat(s.drain(14001)).anyMatch(o->"GOOD".equals(o.msg().get("grade")));
        assertThat(s.view(14001).get("boostCharges")).isEqualTo(0);assertThat(player(s,a).get("good")).isEqualTo(1);
        s.tick(14800);assertThat(s.delta()).isZero();s.tick(14801);assertThat(s.delta()).isEqualTo(1);
    }
    @Test void 혼자는_일반시공_두번_뒤_자재없이_6초간_지붕을_올려_완공한다(){
        CoopSession s=game(false);long end=build(s,13000);end=build(s,end+1000);
        assertThat(s.view(end).get("phase")).isEqualTo("ROOF");assertThat(s.delta()).isEqualTo(2);
        assertThat(materials(s,end)).isEmpty();assertThat(slots(s,end).get(0).get("required")).isEqualTo(0);
        joinRoof(s,a,0,end+1000);s.tick(end+1000);assertThat(s.view(end+1000).get("roofProgress")).isEqualTo(0.0);
        s.tick(end+4000);assertThat(s.view(end+4000).get("roofProgress")).isEqualTo(.5);
        s.assembleCancel(a);s.tick(end+5000);assertThat(s.view(end+5000).get("roofProgress")).isEqualTo(.5);
        joinRoof(s,a,0,end+5000);s.tick(end+8000);assertThat(s.status()).isEqualTo(CoopSession.Status.FINISHED);
        assertThat(s.delta()).isEqualTo(3);assertThat(s.unpaid()).hasSize(1);
    }
    @Test void 둘이_함께_들면_3초에_완공하고_재접속_조회에도_진행이_유지된다(){
        CoopSession s=game(true);long end=13000;
        for(int i=0;i<5;i++)end=build(s,end+1000);
        assertThat(s.view(end).get("goal")).isEqualTo(6);assertThat(s.view(end).get("phase")).isEqualTo("ROOF");
        joinRoof(s,a,0,end);joinRoof(s,b,1,end);s.tick(end+1500);
        assertThat(s.view(end+1500).get("roofProgress")).isEqualTo(.5);
        s.online(b,false,end+1500);s.tick(end+2000);assertThat(s.view(end+2000).get("roofProgress")).isEqualTo(3.5/6);
        s.online(b,true,end+2000);joinRoof(s,b,1,end+2000);s.tick(end+3250);
        assertThat(s.status()).isEqualTo(CoopSession.Status.FINISHED);
    }
}
