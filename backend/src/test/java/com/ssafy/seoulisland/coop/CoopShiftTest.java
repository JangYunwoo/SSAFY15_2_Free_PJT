package com.ssafy.seoulisland.coop;

import static org.assertj.core.api.Assertions.*;
import static com.ssafy.seoulisland.coop.CoopSessionTest.*;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class CoopShiftTest {
    final UUID a=UUID.randomUUID(),b=UUID.randomUUID();
    CoopSession waiting(boolean duo){
        var config=new CoopSettings(1,4,3000,300000,60000,600000,120000,3,3,100,2,4000,1.2,.5,30,60,30,180000,List.of(SITE),true);
        var s=new CoopSession(SITE,config,10000);s.join(a,"나",true,0,0,10000);
        if(duo)s.join(b,"친구",true,0,0,10000);return s;
    }
    CoopSession start(int minutes,boolean duo){
        var s=waiting(duo);s.selectShift(a,minutes,10000);s.setReady(a,true,10000);if(duo)s.setReady(b,true,10000);s.tick(13000);return s;
    }
    long build(CoopSession s,long now){
        s.tick(now);fetchOne(s,a,now);fetchOne(s,a,now);var slot=slots(s,now).get(0);
        s.move(a,((Number)slot.get("x")).doubleValue(),((Number)slot.get("z")).doubleValue());
        int token=(Integer)slot.get("task");s.assembleStart(a,0,token,now+1);
        long duration=((Number)slots(s,now).get(0).get("timingMs")).longValue();
        long hit=now+1+duration/2;s.assembleHit(a,0,token,hit);s.tick(hit+250);return hit+250;
    }
    @Test void 방장만_시간을_고르고_변경하면_준비가_풀리며_시작후에는_못바꾼다(){
        var s=waiting(true);s.selectShift(a,1,10000);s.setReady(a,true,10000);s.setReady(b,true,10000);
        assertThat(s.status()).isEqualTo(CoopSession.Status.READY);
        s.selectShift(a,1,10001);assertThat(s.status()).isEqualTo(CoopSession.Status.READY);
        assertThatThrownBy(()->s.selectShift(b,5,10001)).hasMessageContaining("방장");
        assertThatThrownBy(()->s.selectShift(a,2,10001)).hasMessageContaining("1분");
        s.selectShift(a,5,10002);assertThat(s.status()).isEqualTo(CoopSession.Status.WAITING);
        assertThat(player(s,a).get("ready")).isEqualTo(false);assertThat(player(s,b).get("ready")).isEqualTo(false);
        s.setReady(a,true,10003);s.setReady(b,true,10003);s.tick(13003);
        assertThat(s.view(13003).get("endsAt")).isEqualTo(313003L);
        assertThatThrownBy(()->s.selectShift(a,1,14000)).hasMessageContaining("시작");
    }
    @Test void 시간별_기본급과_추가금은_서버가_계산하고_중도종료는_추가금이_없다(){
        assertThat(CoopShifts.pay(1,60000,100,0,true).total()).isEqualTo(100);
        assertThat(CoopShifts.pay(3,180000,100,0,true).total()).isEqualTo(330);
        assertThat(CoopShifts.pay(5,300000,100,0,true).total()).isEqualTo(600);
        assertThat(CoopShifts.pay(5,300000,100,999,true).total()).isEqualTo(650);
        assertThat(CoopShifts.pay(5,30000,100,999,false).total()).isEqualTo(50);
        assertThat(CoopShifts.pay(5,300000,0,999,true).total()).isZero();
        assertThat(CoopShifts.pay(5,300000,4,0,true).total()).isEqualTo(120);
    }
    @Test void 완공해도_근무는_계속되고_감상후_새작업이_다른_토큰으로_시작된다(){
        var s=start(1,false);int first=(Integer)slots(s,13000).get(0).get("task");
        long end=build(s,13000);end=build(s,end+1000);var roof=slots(s,end).get(0);
        s.move(a,((Number)roof.get("x")).doubleValue(),((Number)roof.get("z")).doubleValue());
        s.assembleStart(a,0,(Integer)roof.get("task"),end);s.tick(end+6000);
        assertThat(s.status()).isEqualTo(CoopSession.Status.PLAYING);assertThat(s.view(end+6000).get("phase")).isEqualTo("CELEBRATE");
        assertThat(s.view(end+6000).get("completedRounds")).isEqualTo(1);assertThat(s.delta()).isEqualTo(3);
        s.tick(end+12000);assertThat(s.view(end+12000).get("phase")).isEqualTo("BUILD");
        assertThat(slots(s,end+12000).get(0).get("task")).isNotEqualTo(first);assertThat(s.delta()).isEqualTo(3);
        s.tick(73000);assertThat(s.status()).isEqualTo(CoopSession.Status.FINISHED);
        assertThat(s.view(73000).get("outcome")).isEqualTo("SHIFT_COMPLETE");
        assertThat(s.unpaid()).singleElement().extracting(CoopSession.Result::amount).isEqualTo(104);
    }
    @Test void 중도정산은_다른_플레이어_근무와_분리하고_마지막_정산에서_다시_지급하지_않는다(){
        var s=start(3,true);build(s,13000);s.leave(a,CoopSession.Left.VOLUNTARY,43000);
        assertThat(s.status()).isEqualTo(CoopSession.Status.PLAYING);
        assertThat(s.unpaid()).singleElement().extracting(CoopSession.Result::amount).isEqualTo(50);
        s.paid(a,50,50);assertThat(s.unpaid()).isEmpty();
        s.tick(193000);assertThat(s.unpaid()).isEmpty();
        assertThat(s.view(193000).get("outcome")).isEqualTo("SHIFT_COMPLETE");
    }
    @Test void 대기만_하거나_미완료_작업에_자재만_넣고_떠나면_급여는_없다(){
        var s=start(1,false);fetchOne(s,a,13000);fetchOne(s,a,13000);s.leave(a,CoopSession.Left.VOLUNTARY,43000);
        assertThat(s.unpaid()).isEmpty();assertThat(player(s,a).get("completedUnits")).isEqualTo(0);
        var idle=start(1,false);idle.tick(73000);assertThat(idle.unpaid()).isEmpty();
    }
    @Test void 마감_이후_타이밍_입력이나_늦은_틱으로_미완료_작업이_추가되지_않는다(){
        var s=start(1,false);s.tick(72000);fetchOne(s,a,72000);fetchOne(s,a,72000);var slot=slots(s,72000).get(0);
        s.move(a,-2,0);s.assembleStart(a,0,(Integer)slot.get("task"),72000);
        s.assembleHit(a,0,(Integer)slot.get("task"),74000);s.tick(80000);
        assertThat(s.delta()).isZero();assertThat(s.unpaid()).isEmpty();
    }
    @Test void 연결이_끊긴_채_유예가_끝나면_끊긴_시각까지만_정산한다(){
        var s=start(3,true);build(s,13000);s.online(a,false,43000);s.sweep(103001);
        assertThat(s.unpaid()).singleElement().extracting(CoopSession.Result::amount).isEqualTo(50);
        assertThat(s.status()).isEqualTo(CoopSession.Status.PLAYING);
    }
    @Test void 마감시각_직후_나가기를_눌러도_만기_추가금을_잃지_않는다(){
        var s=start(3,true);build(s,13000);s.leave(a,CoopSession.Left.VOLUNTARY,193001);
        assertThat(s.view(193001).get("outcome")).isEqualTo("SHIFT_COMPLETE");
        assertThat(s.unpaid()).singleElement().extracting(CoopSession.Result::amount).isEqualTo(112);
    }
}
