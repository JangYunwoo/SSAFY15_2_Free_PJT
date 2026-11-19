package com.ssafy.seoulisland.soccer;

import static org.assertj.core.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;

class SoccerMatchTest {
    long now=1000;
    SoccerMatch match(int n){SoccerMatch r=new SoccerMatch("테스트 축구",6,now,new Random(42));for(int i=0;i<n;i++){UUID id=UUID.randomUUID();r.join(id,"주민"+i,null,now);r.attach(id,"socket"+i,now);}return r;}
    @Test void followingAgentJoinsWithoutUsingHumanSlot(){
        SoccerMatch r=match(1);UUID companion=UUID.randomUUID();r.companion(companion,"동행 주민");
        assertThat(r.players).hasSize(1);assertThat(r.companions).hasSize(1);assertThat(r.actors).anySatisfy(a->{assertThat(a.companionId).isEqualTo(companion);assertThat(a.companionName).isEqualTo("동행 주민");assertThat(a.human).isNull();});
        r.ready(r.host,true);r.start(r.host,now);assertThat(r.phase).isEqualTo("countdown");
    }
    void start(SoccerMatch r){for(var p:r.players.values())r.ready(p.id,true);r.start(r.host,now);now=r.startsAt;r.tick(now);}
    SoccerMatch.Actor actor(SoccerMatch r,UUID player){return r.actors.stream().filter(a->a.human!=null&&a.human.id.equals(player)).findFirst().orElseThrow();}
    void clearField(SoccerMatch r){int i=0;for(var a:r.actors){a.x=-8+(i++*3);a.z=6;a.vx=a.vz=0;a.cd=10;}r.owner=null;r.bx=r.bz=r.by=r.bvx=r.bvz=r.bvy=0;}
    @Test void sixHumansAreBalancedThreePerTeamAndReadyResetsOnTeamChange(){
        SoccerMatch r=match(6);assertThat(r.teamCount("B")).isEqualTo(3);assertThat(r.teamCount("R")).isEqualTo(3);assertThat(r.players.values().stream().map(p->p.slot).distinct()).hasSize(6);
        var red=r.players.values().stream().filter(p->p.team.equals("R")).findFirst().orElseThrow();assertThatThrownBy(()->r.team(red.id,"B")).isInstanceOf(IllegalArgumentException.class);
        SoccerMatch co=match(2);var b=co.players.values().stream().filter(p->p.team.equals("R")).findFirst().orElseThrow();for(var p:co.players.values())co.ready(p.id,true);co.team(b.id,"B");assertThat(co.teamCount("B")).isEqualTo(2);assertThat(co.players.values()).noneMatch(p->p.ready);
        start(co);assertThat(co.phase).isEqualTo("playing");assertThat(co.actors.stream().filter(a->a.human==null).count()).isEqualTo(4);
    }
    @Test void hostAndTwoConnectedReadyHumansAreRequiredToStart(){
        SoccerMatch r=match(1);r.ready(r.host,true);assertThatThrownBy(()->r.start(r.host,now)).isInstanceOf(IllegalArgumentException.class);
        UUID b=UUID.randomUUID();r.join(b,"새 주민",null,now);r.attach(b,"b",now);assertThatThrownBy(()->r.start(b,now)).isInstanceOf(IllegalArgumentException.class);assertThatThrownBy(()->r.start(r.host,now)).isInstanceOf(IllegalArgumentException.class);
        start(r);assertThatThrownBy(()->r.join(UUID.randomUUID(),"늦은 참가",null,now)).isInstanceOf(IllegalArgumentException.class);
    }
    @Test void controlsAreNormalizedBoundedStaleAfter300msAndReplaysIgnored(){
        SoccerMatch r=match(2);start(r);var p=r.member(r.host);var a=actor(r,p.id);a.x=-3;a.z=0;double before=a.x;
        r.input(p.id,1000,0,true,"",1,now);r.tick(now+=100);assertThat(a.x-before).isBetween(0.0,.65);
        r.input(p.id,-1,0,false,"",1,now);assertThat(p.mx).isEqualTo(1);r.input(p.id,Double.NaN,0,false,"",2,now);assertThat(p.mx).isEqualTo(1);
        for(int i=0;i<30;i++)r.tick(now+=50);assertThat(Math.abs(a.vx)).isLessThan(.001);assertThat(a.x).isBetween(-10.7,10.7);assertThat(a.z).isBetween(-6.7,6.7);
    }
    @Test void actionsRequirePossessionAndTacklesRespectTeamHeightAndCooldown(){
        SoccerMatch r=match(2);start(r);clearField(r);var me=actor(r,r.host);var opponent=r.actors.stream().filter(a->!a.team.equals(me.team)).findFirst().orElseThrow();me.x=0;me.z=0;me.cd=0;opponent.x=1;opponent.z=0;r.owner=opponent;r.bx=1;r.bz=0;
        r.action(me,"shoot");assertThat(r.owner).isEqualTo(opponent);
        r.action(me,"tackle");assertThat(r.owner).isEqualTo(me);assertThat(me.human.tackles).isEqualTo(1);assertThat(opponent.cd).isEqualTo(1);
        r.owner=opponent;r.action(me,"tackle");assertThat(r.owner).isEqualTo(opponent);
        me.tackleCD=0;r.by=2;r.action(me,"tackle");assertThat(r.owner).isEqualTo(opponent);
        me.tackleCD=0;r.by=0;r.owner=r.actors.stream().filter(a->a!=me&&a.team.equals(me.team)).findFirst().orElseThrow();r.action(me,"tackle");assertThat(r.owner).isNotEqualTo(me);
    }
    @Test void passAndShotUseServerFacingAndCannotBeRepeatedWithoutCooldown(){
        SoccerMatch r=match(2);start(r);clearField(r);var a=actor(r,r.host);a.x=0;a.z=0;a.yaw=Math.PI/2;a.cd=0;r.owner=a;
        r.action(a,"shoot");assertThat(r.owner).isNull();assertThat(r.bvx).isGreaterThan(13);assertThat(r.bvy).isEqualTo(2.4);double vx=r.bvx;r.action(a,"shoot");assertThat(r.bvx).isEqualTo(vx);
        a.cd=0;r.owner=a;r.action(a,"pass");assertThat(r.owner).isNull();assertThat(Math.hypot(r.bvx,r.bvz)).isBetween(5.5,9.2);assertThat(r.bvy).isZero();
    }
    @Test void aFullLowCrossingScoresOnceThenConcedingSideKicksOff(){
        SoccerMatch r=match(2);start(r);clearField(r);r.bx=SoccerMatch.FX+SoccerMatch.R+.01;r.bz=0;r.by=0;r.lastTouch=actor(r,r.host);
        r.step(.001,now);assertThat(r.blue).isEqualTo(1);assertThat(r.red).isZero();assertThat(r.member(r.host).goals).isEqualTo(1);
        r.step(.01,now+20);r.tick(now+=500);assertThat(r.blue).isEqualTo(1);
        now=r.pauseUntil+1;r.tick(now);assertThat(r.bx).isZero();assertThat(r.goalTeam).isEmpty();assertThat(r.blue).isEqualTo(1);
        assertThat(r.actors.stream().filter(a->a.id.equals("R-fw")).findFirst().orElseThrow().x).isEqualTo(.5);
    }
    @Test void highOrOutsideShotsDoNotCountAndWallsKeepBallInside(){
        SoccerMatch r=match(2);start(r);clearField(r);r.bx=SoccerMatch.FX+.3;r.by=2;r.bvx=10;r.ball(.001);assertThat(r.bx).isLessThan(SoccerMatch.FX);assertThat(r.bvx).isNegative();
        r.bx=SoccerMatch.FX+.3;r.by=0;r.bz=4;r.bvx=10;r.ball(.001);assertThat(r.bx).isLessThan(SoccerMatch.FX);
        r.bz=9;r.bvz=10;r.ball(.001);assertThat(r.bz).isLessThan(SoccerMatch.FZ);assertThat(r.bvz).isNegative();assertThat(r.blue+r.red).isZero();
    }
    @Test void disconnectNeutralizesInputAllowsRejoinAndEventuallyHandsOffToAi(){
        SoccerMatch r=match(2);start(r);UUID id=r.host;var p=r.member(id);r.input(id,1,0,true,"shoot",1,now);String slot=p.slot;
        r.detach(id,p.socket,now);assertThat(p.mx).isZero();assertThat(p.action).isEmpty();r.tick(now+=100);r.attach(id,"replacement",now);assertThat(p.slot).isEqualTo(slot);
        r.detach(id,"old-socket",now);assertThat(p.socket).isEqualTo("replacement");
        r.detach(id,"replacement",now);r.tick(now+=31_000);assertThat(p.left).isTrue();assertThat(r.actors.stream().filter(a->a.id.equals(slot)).findFirst().orElseThrow().human).isNull();assertThat(r.host).isNotEqualTo(id);
    }
    @Test void clockEndsAtNinetySecondsEvenAfterALongDelayedTick(){
        SoccerMatch r=match(2);start(r);long end=r.endsAt;r.tick(end+1000);assertThat(r.phase).isEqualTo("finished");assertThat(r.view(r.host,end+1000,true).get("remaining")).isEqualTo(0.0);int blue=r.blue;r.goal("B",end+2000);assertThat(r.blue).isEqualTo(blue);
        r.input(r.host,1,0,true,"shoot",5,end+2000);assertThat(r.member(r.host).action).isEmpty();
    }
    @Test void fullAiMatchStaysFiniteScoresAndEndsWithoutDuplicateGoals(){
        SoccerMatch r=match(2);start(r);for(var p:r.players.values()){p.socket=null;p.detachedAt=r.endsAt;}
        int previous=0;
        while(now<r.endsAt){r.tick(now+=50);assertThat(r.blue+r.red-previous).isBetween(0,1);previous=r.blue+r.red;
            assertThat(Double.isFinite(r.bx)&&Double.isFinite(r.bz)&&Double.isFinite(r.by)).isTrue();
            for(var a:r.actors){assertThat(a.x).isBetween(-10.7,10.7);assertThat(a.z).isBetween(-6.7,6.7);}
        }
        assertThat(r.phase).isEqualTo("finished");assertThat(r.blue+r.red).isPositive();
    }
}
