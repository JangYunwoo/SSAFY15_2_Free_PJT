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
    @Test void 긴_근무는_한_건물의_공정과_작업량과_지붕_작업이_늘어난다(){
        for(int minutes:new int[]{1,3,5}){
            var s=start(minutes,false);var v=s.view(13000);
            assertThat((List<?>)v.get("buildStages")).hasSize(minutes+3);
            assertThat(v.get("goal")).isEqualTo(6*minutes+1);
            assertThat(v.get("roofTargetMs")).isEqualTo(6000L*minutes);
            assertThat(v.get("completedRounds")).isEqualTo(0);
            var duo=start(minutes,true);assertThat(duo.view(13000).get("goal")).isEqualTo(12*minutes+1);
        }
        assertThat(CoopShifts.workGoal(5,4,2)).isEqualTo(60);
        assertThat(CoopShifts.plans()).extracting(p->p.get("stages")).containsExactly(4,6,8);
    }
    @Test void 다음_공정에서도_건물과_기여도를_유지하고_이전_작업_토큰은_거절한다(){
        var s=start(1,false);int first=(Integer)slots(s,13000).get(0).get("task");
        long end=build(s,13000);int before=(Integer)player(s,a).get("completedUnits");
        end=build(s,end+1000);var v=s.view(end);
        assertThat(v.get("assembled")).isEqualTo(2);assertThat(v.get("goal")).isEqualTo(7);
        var stage=(java.util.Map<?,?>)v.get("buildStage");assertThat(stage.get("index")).isEqualTo(1);assertThat(stage.get("completed")).isEqualTo(0);
        assertThat((Integer)player(s,a).get("completedUnits")).isGreaterThan(before);
        assertThat(v.get("boostCharges")).isEqualTo(2);
        var slot=slots(s,end).get(0);assertThat(slot.get("task")).isNotEqualTo(first);
        s.assembleStart(a,0,first,end+1);s.assembleHit(a,0,first,end+2);
        assertThat(slots(s,end+2).get(0).get("by")).isNull();assertThat(s.delta()).isEqualTo(2);
    }
    @Test void 장기_근무의_단계와_진행은_재조회해도_그대로이고_끝나면_공사장이_복원된다(){
        var s=start(5,false);long now=13000;
        for(int i=0;i<5;i++)now=build(s,now+100);
        var before=s.view(now);assertThat(((java.util.Map<?,?>)before.get("buildStage")).get("index")).isEqualTo(1);
        s.online(a,false,now);s.online(a,true,now+100);
        var restored=s.view(now+100);assertThat(restored.get("buildStage")).isEqualTo(before.get("buildStage"));
        assertThat(restored.get("assembled")).isEqualTo(5);assertThat(restored.get("completedRounds")).isEqualTo(0);
        s.tick(313000);assertThat(s.view(313000).get("outcome")).isEqualTo("SHIFT_COMPLETE");
        assertThat(s.construction(313000).get("status")).isEqualTo("IDLE");
    }
    @Test void 마감까지_유지한_지붕_작업은_마지막_구간까지_정확히_반영한다(){
        var s=start(1,false);long now=13000;int goal=(Integer)s.view(now).get("goal");
        for(int i=0;i<goal-1;i++)now=build(s,now+100);
        var roof=slots(s,now).get(0);s.move(a,0,2.65);s.assembleStart(a,0,(Integer)roof.get("task"),67000);
        s.tick(73000);assertThat(s.view(73000).get("completedRounds")).isEqualTo(1);
        assertThat(s.view(73000).get("assembled")).isEqualTo(goal);
        assertThat(s.unpaid()).singleElement().extracting(CoopSession.Result::amount).isEqualTo(110);
        assertThat(s.construction(73001).get("assembled")).isEqualTo(goal);
        assertThat(s.construction(79000).get("status")).isEqualTo("IDLE");
    }
    @Test void 한_건물의_공정을_이어_완공하고_감상후에도_새_건물을_만들지_않는다(){
        var s=start(1,false);int first=(Integer)slots(s,13000).get(0).get("task");
        int goal=(Integer)s.view(13000).get("goal");assertThat(goal).isEqualTo(7);
        long end=13000;
        for(int i=0;i<goal-1;i++){end=build(s,end+100);assertThat(s.view(end).get("assembled")).isEqualTo(i+1);}
        var roof=slots(s,end).get(0);
        s.move(a,((Number)roof.get("x")).doubleValue(),((Number)roof.get("z")).doubleValue());
        s.assembleStart(a,0,(Integer)roof.get("task"),end);s.tick(end+6000);
        assertThat(s.status()).isEqualTo(CoopSession.Status.PLAYING);assertThat(s.view(end+6000).get("phase")).isEqualTo("CELEBRATE");
        assertThat(s.view(end+6000).get("completedRounds")).isEqualTo(1);assertThat(s.delta()).isEqualTo(goal);
        s.tick(end+12000);assertThat(s.view(end+12000).get("phase")).isEqualTo("CELEBRATE");
        assertThat(slots(s,end+12000)).isEmpty();assertThat(s.delta()).isEqualTo(goal);
        assertThat(s.workshopMove(a,.2,2.65,0,end+12000)).isNotNull();
        s.assembleStart(a,0,first,end+12000);assertThat(slots(s,end+12000)).isEmpty();
        s.tick(73000);assertThat(s.status()).isEqualTo(CoopSession.Status.FINISHED);
        assertThat(s.view(73000).get("outcome")).isEqualTo("SHIFT_COMPLETE");
        assertThat(s.unpaid()).singleElement().extracting(CoopSession.Result::amount).isEqualTo(110);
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
