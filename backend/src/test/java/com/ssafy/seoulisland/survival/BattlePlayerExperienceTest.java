package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

class BattlePlayerExperienceTest {
    final JsonMapper mapper=new JsonMapper();
    BattleMatch room(){var r=new BattleMatch(1000,new Random(19));for(int i=0;i<4;i++){UUID id=UUID.randomUUID();r.join(id,"player"+i,mapper.readTree("{}"),null,1000);r.attach(id,"s"+i,1000);}r.start(1000);r.phase="playing";r.scale=1;r.lastStep=4050;r.elapsed=10;int i=0;for(var p:r.players.values())if(i++>1){p.alive=false;p.left=true;}return r;}
    BattleMatch.Fighter listener(BattleMatch r){return r.member(r.host);}
    BattleMatch.Fighter source(BattleMatch r){return r.players.values().stream().filter(p->p!=listener(r)&&p.alive).findFirst().orElseThrow();}
    double[] local(double x,double z){var p=BattleRules.DATA.path("map").path("environment").path("pois").get(0);double a=p.path("rotationY").asDouble();return new double[]{p.path("x").asDouble()+x*Math.cos(a)+z*Math.sin(a),p.path("z").asDouble()-x*Math.sin(a)+z*Math.cos(a)};}
    void wallPair(BattleMatch r){var p=BattleRules.DATA.path("map").path("environment").path("pois").get(0);double depth=p.path("localDepth").asDouble();double[] a=local(3,depth/2+.8),b=local(3,depth/2-.8);var l=listener(r);var s=source(r);l.x=a[0];l.z=a[1];s.x=b[0];s.z=b[1];s.guns[0]=new BattleMatch.Gun("rifle");assertThat(BattleMatch.visible(l.x,l.z,s.x,s.z)).isFalse();}
    @Test void hiddenShotIsAudibleWithoutExposingItsVisualOrExactPosition(){
        var r=room();wallPair(r);var s=source(r);var l=listener(r);r.shoot(s);var view=mapper.valueToTree(r.view(l.id,4050,false));
        assertThat(view.path("audio").size()).isEqualTo(1);assertThat(view.path("effects").isEmpty()).isTrue();var audio=view.path("audio").get(0);
        assertThat(audio.path("occluded").asBoolean()).isTrue();assertThat(audio.path("kind").asText()).isEqualTo("shot");
        for(String field:List.of("actor","source","name","x","y","z","distance"))assertThat(audio.has(field)).as(field).isFalse();
        var heard=BattleAcoustics.hear(l.x,l.z,s.x,s.z,"shot","rifle");assertThat(audio.path("gain").asDouble()).isEqualTo(heard.gain());assertThat(audio.path("bearing").asDouble()).isEqualTo(heard.bearing());
    }
    @Test void soundStaysAtItsEmissionPointAndExpiresRatherThanFollowingHiddenTargets(){
        var r=room();wallPair(r);var s=source(r);var l=listener(r);r.shoot(s);var before=mapper.valueToTree(r.view(l.id,4050,false)).path("audio");s.x=-90;s.z=90;
        assertThat(mapper.valueToTree(r.view(l.id,4050,false)).path("audio")).isEqualTo(before);r.elapsed+=1;assertThat(mapper.valueToTree(r.view(l.id,5050,false)).path("audio").isEmpty()).isTrue();
        assertThat(BattleAcoustics.hear(70,70,-70,-70,"shot","rifle")).isNull();
    }
    @Test void footstepsRequireActualMovementAndDoNotSoundWhilePushingIntoAWall(){
        var r=room();var s=source(r);s.x=70;s.z=70;listener(r).x=-70;listener(r).z=-70;r.input(s.id,1,1,0,0,0,false,4050);r.step(.05,4100);
        assertThat(r.soundEvents.stream().filter(e->e.get("kind").equals("step")).count()).isEqualTo(1);r.soundEvents.clear();
        var p=BattleRules.DATA.path("map").path("environment").path("pois").get(0);double[] pos=local(3,p.path("localDepth").asDouble()/2+.41);s.x=pos[0];s.z=pos[1];s.footAt=0;
        r.input(s.id,2,0,-1,-p.path("rotationY").asDouble(),0,false,4150);r.step(.05,4150);assertThat(r.soundEvents).isEmpty();
    }
    @Test void ownSoundIsNotDuplicatedButSpectatedBotSoundsRemainAudible(){
        var r=room();var l=listener(r);var s=source(r);l.guns[0]=new BattleMatch.Gun("pistol");r.shoot(l);assertThat(mapper.valueToTree(r.view(l.id,4050,false)).path("audio").isEmpty()).isTrue();
        l.alive=false;s.guns[0]=new BattleMatch.Gun("rifle");r.shoot(s);var audio=mapper.valueToTree(r.view(l.id,4050,false)).path("audio");assertThat(audio.size()).isEqualTo(1);assertThat(audio.get(0).path("self").asBoolean()).isTrue();
    }
    @Test void deathRecapUsesActualWeaponSnapshotAndCappedDamageWithoutOpponentDetails(){
        var r=room();var l=listener(r);var s=source(r);s.guns[0]=new BattleMatch.Gun("shotgun");r.hurt(l,30,s,"rifle",17);
        assertThat(mapper.valueToTree(r.view(l.id,4050,false)).path("recap").isNull()).isTrue();r.elapsed=10.1;r.hurt(l,100,s,"rifle",17);
        var recap=mapper.valueToTree(r.view(l.id,4150,false)).path("recap");assertThat(recap.path("cause").asText()).isEqualTo("combat");assertThat(recap.path("entries").size()).isEqualTo(1);var hit=recap.path("entries").get(0);
        assertThat(hit.path("damage").asDouble()).isEqualTo(100);assertThat(hit.path("weapon").asText()).isEqualTo("rifle");assertThat(hit.path("distance").asInt()).isEqualTo(15);
        for(String field:List.of("actor","source","name","x","z"))assertThat(hit.has(field)).isFalse();r.elapsed=100;assertThat(mapper.valueToTree(r.view(l.id,100000,false)).path("recap")).isEqualTo(recap);
    }
    @Test void zoneRecapHasNoDistanceAndOldInjuriesDoNotDescribeTheDeath(){
        var r=room();var l=listener(r);r.hurt(l,10,source(r));r.elapsed=23;r.hurt(l,200,null);var recap=mapper.valueToTree(r.view(l.id,5000,false)).path("recap");
        assertThat(recap.path("cause").asText()).isEqualTo("zone");assertThat(recap.path("entries").size()).isEqualTo(1);assertThat(recap.path("entries").get(0).path("distance").isNull()).isTrue();
    }
    @Test void foldedUpgradeCanKeepMovingAndFiringAndStillConsumesOnlyOneChip(){
        var r=room();var p=listener(r);p.x=70;p.z=70;source(r).x=-70;source(r).z=-70;p.guns[0]=new BattleMatch.Gun("pistol");p.chips=2;r.action(p.id,"upgradeOpen",-1,"","",4050);String token=p.upgradeToken;
        r.input(p.id,1,1,0,0,0,true,4050);r.step(.05,4100);assertThat(p.x).isGreaterThan(70);assertThat(p.gun().magazine).isEqualTo(7);assertThat(p.upgradeToken).isEqualTo(token);
        r.choose(p,token,"power",4100);assertThat(p.chips).isEqualTo(1);assertThatThrownBy(()->r.choose(p,token,"power",4100)).isInstanceOf(IllegalArgumentException.class);assertThat(p.chips).isEqualTo(1);
    }
    @Test void soundAndDamageHistoryStayBoundedDuringLongSessions(){
        var r=room();var p=listener(r);for(int i=0;i<1000;i++){r.elapsed=i*.51;r.sound("step",p);BattleDamageRecap.record(p,r.elapsed,.1,null,"zone",0);}
        assertThat(r.soundEvents.size()).isEqualTo(96);assertThat(p.damageLog.size()).isLessThanOrEqualTo(40);assertThat(p.damageLog.peekFirst().at).isGreaterThanOrEqualTo(r.elapsed-12);
    }
}
