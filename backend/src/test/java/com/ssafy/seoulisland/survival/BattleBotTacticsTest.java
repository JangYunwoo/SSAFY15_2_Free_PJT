package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

class BattleBotTacticsTest {
    record Duel(BattleMatch room,BattleMatch.Fighter bot,BattleMatch.Fighter human) {}
    Duel duel(){
        var r=new BattleMatch(1000,new Random(71));UUID id=UUID.randomUUID();r.join(id,"human",new JsonMapper().readTree("{}"),null,1000);r.attach(id,"s",1000);r.addPracticeBots(1000);r.start(1000);r.phase="playing";r.lastStep=4050;r.loot.clear();
        var bot=r.players.values().stream().filter(p->p.bot).findFirst().orElseThrow();
        for(var p:r.players.values())if(p.bot&&p!=bot){p.alive=false;p.left=true;}
        bot.guns[0]=new BattleMatch.Gun("pistol");bot.ammo.put("pistol",20);return new Duel(r,bot,r.member(id));
    }
    void advance(BattleMatch r,int ms){for(int i=0;i<ms&&r.phase.equals("playing");i+=50)r.tick(r.lastStep+50);}
    void place(BattleMatch.Fighter p,double x,double z){assertThat(BattleRules.walkable(x,z)).isTrue();p.x=x;p.z=z;}
    double[] local(double x,double z){var p=BattleRules.DATA.path("map").path("environment").path("pois").get(0);double a=p.path("rotationY").asDouble();return new double[]{p.path("x").asDouble()+x*Math.cos(a)+z*Math.sin(a),p.path("z").asDouble()-x*Math.sin(a)+z*Math.cos(a)};}
    void oppositeWall(Duel d){double depth=BattleRules.DATA.path("map").path("environment").path("pois").get(0).path("localDepth").asDouble();double[] outside=local(3,depth/2+.8),inside=local(3,depth/2-.8);place(d.bot,outside[0],outside[1]);place(d.human,inside[0],inside[1]);assertThat(BattleMatch.visible(d.bot.x,d.bot.z,d.human.x,d.human.z)).isFalse();}
    @Test void realShotsBehindWallsProduceAnApproximateSearchAreaNotAnAimTarget(){
        var d=duel();oppositeWall(d);var b=d.room.bots.brain(d.bot);d.human.guns[0]=new BattleMatch.Gun("rifle");d.room.shoot(d.human);
        assertThat(d.human.gun().magazine).isEqualTo(23);assertThat(b.heardCount).isEqualTo(1);assertThat(b.target).isNull();
        double heardX=b.heardX,heardZ=b.heardZ;assertThat(Math.hypot(heardX-d.human.x,heardZ-d.human.z)).isGreaterThan(2);
        d.room.bots.decide(d.bot,b,4050);assertThat(b.enemy).isNull();assertThat(b.mode).isEqualTo(BattleBots.Mode.INVESTIGATE);
        place(d.human,-90,90);d.room.bots.drive(d.bot,b,4350);assertThat(d.bot.fire).isFalse();assertThat(b.heardX).isEqualTo(heardX);assertThat(b.heardZ).isEqualTo(heardZ);
        d.room.bots.decide(d.bot,b,15050);assertThat(b.mode).isNotEqualTo(BattleBots.Mode.INVESTIGATE);
    }
    @Test void emptyGunsAndDistantShotsDoNotGenerateHearing(){
        var d=duel();place(d.bot,70,70);place(d.human,-70,-70);d.human.guns[0]=new BattleMatch.Gun("rifle");var b=d.room.bots.brain(d.bot);
        d.room.shoot(d.human);assertThat(b.heardCount).isZero();oppositeWall(d);d.human.gun().magazine=0;d.room.shoot(d.human);assertThat(b.heardCount).isZero();
    }
    @Test void damageBehindAWallTriggersRetreatWithoutRevealingTheAttackersLocation(){
        var d=duel();oppositeWall(d);d.room.hurt(d.bot,30,d.human);var b=d.room.bots.brain(d.bot);
        assertThat(b.hurtCount).isEqualTo(1);assertThat(b.retreatUntil).isGreaterThan(d.room.lastStep);assertThat(b.target).isNull();
        assertThat(Math.hypot(b.hurtX-d.bot.x,b.hurtZ-d.bot.z)).isCloseTo(18,within(.001));
        d.room.bots.decide(d.bot,b,4200);assertThat(b.mode).isIn(BattleBots.Mode.RETREAT,BattleBots.Mode.HOLD_COVER);d.room.bots.drive(d.bot,b,4200);assertThat(d.bot.fire).isFalse();
    }
    record CoverPair(BattleBots.Point cover,BattleBots.Point peek,BattleBots.Threat threat) {}
    CoverPair coverPair(BattleBots ai){
        for(var cover:BattleBots.COVER)for(int angle=0;angle<8;angle++){
            double a=angle*Math.PI/4,x=cover.x()+Math.cos(a)*16,z=cover.z()+Math.sin(a)*16;
            if(!ai.safeGoal(x,z,8)||BattleMatch.visible(cover.x(),cover.z(),x,z))continue;
            var threat=new BattleBots.Threat(x,z);var peek=ai.peekPoint(cover,threat,1);if(peek!=null)return new CoverPair(cover,peek,threat);
        }throw new AssertionError("No real map cover/peek pair");
    }
    BattleBots.Brain protectedBot(Duel d,CoverPair pair){
        place(d.bot,pair.cover.x(),pair.cover.z());place(d.human,pair.threat.x(),pair.threat.z());var b=d.room.bots.brain(d.bot);
        b.cover=pair.cover;b.peek=pair.peek;b.coverUntil=20000;b.target=d.human.id;b.lastX=d.human.x;b.lastZ=d.human.z;b.seenAt=4050;b.acquiredAt=1000;b.holdUntil=4650;return b;
    }
    @Test void botHoldsRealCoverPeeksToFireThenReturnsWithoutShootingThroughTheWall(){
        var d=duel();var pair=coverPair(d.room.bots);var b=protectedBot(d,pair);d.bot.yaw=Math.atan2(d.human.x-d.bot.x,d.bot.z-d.human.z);
        d.room.bots.decide(d.bot,b,4050);d.room.bots.drive(d.bot,b,4050);assertThat(b.mode).isEqualTo(BattleBots.Mode.HOLD_COVER);assertThat(d.bot.fire).isFalse();
        d.room.bots.decide(d.bot,b,4950);assertThat(b.mode).isEqualTo(BattleBots.Mode.PEEK);assertThat(BattleNavigation.clear(d.bot.x,d.bot.z,b.goalX,b.goalZ)).isTrue();
        place(d.bot,b.goalX,b.goalZ);d.bot.yaw=Math.atan2(d.human.x-d.bot.x,d.bot.z-d.human.z);d.room.bots.decide(d.bot,b,5250);d.room.bots.drive(d.bot,b,5250);assertThat(d.bot.fire).isTrue();
        d.room.bots.decide(d.bot,b,6750);assertThat(b.mode).isIn(BattleBots.Mode.SEEK_COVER,BattleBots.Mode.HOLD_COVER);d.room.bots.drive(d.bot,b,6750);assertThat(d.bot.fire).isFalse();
    }
    @Test void coverReloadUsesTheSameTimerAndReserveAsAHuman(){
        var d=duel();var pair=coverPair(d.room.bots);var b=protectedBot(d,pair);d.bot.gun().magazine=1;
        d.room.bots.decide(d.bot,b,4050);d.room.bots.drive(d.bot,b,4050);assertThat(b.mode).isEqualTo(BattleBots.Mode.RELOAD);assertThat(d.bot.reloadUntil).isEqualTo(5450);assertThat(d.bot.ix).isZero();assertThat(d.bot.iz).isZero();
        advance(d.room,2000);assertThat(d.bot.gun().magazine).isEqualTo(8);assertThat(d.bot.ammo.get("pistol")).isEqualTo(13);
    }
    @Test void lostVisualContactKeepsOnlyTheLastSeenPositionAndEventuallyExpires(){
        var d=duel();var pair=coverPair(d.room.bots);place(d.bot,pair.peek.x(),pair.peek.z());place(d.human,pair.threat.x(),pair.threat.z());var b=d.room.bots.brain(d.bot);d.bot.yaw=Math.atan2(d.human.x-d.bot.x,d.bot.z-d.human.z);d.room.bots.perceive(d.bot,b,4050);assertThat(b.enemy).isEqualTo(d.human.id);double seenX=d.human.x,seenZ=d.human.z;
        place(d.human,-90,90);d.room.bots.perceive(d.bot,b,4350);assertThat(b.enemy).isNull();assertThat(b.lastX).isEqualTo(seenX);assertThat(b.lastZ).isEqualTo(seenZ);d.room.bots.drive(d.bot,b,4350);assertThat(d.bot.fire).isFalse();assertThat(d.room.bots.threat(b,11000)).isNull();
    }
    @Test void rotationPreemptsHealingAndUpgradesAndActuallyEscapesTheZone(){
        var d=duel();for(int i=0;i<d.room.zoneCenters.size();i++)d.room.zoneCenters.set(i,new double[]{0,0});d.room.elapsed=100;place(d.bot,70,70);place(d.human,-70,-70);
        d.bot.hp=60;d.bot.heals=1;d.bot.healUntil=7050;d.bot.chips=1;d.room.openUpgrade(d.bot,4050);var b=d.room.bots.brain(d.bot);d.room.bots.decide(d.bot,b,4050);
        assertThat(b.mode).isEqualTo(BattleBots.Mode.ROTATE);assertThat(d.bot.healUntil).isZero();assertThat(d.bot.upgradeUntil).isZero();assertThat(Math.hypot(b.goalX,b.goalZ)).isLessThan(75);
        advance(d.room,12000);assertThat(Math.hypot(d.bot.x,d.bot.z)).isLessThan(75);assertThat(b.zoneDamage).isLessThan(30);assertThat(d.bot.alive).isTrue();
    }
    @Test void announcedMovingCircleTriggersRotationBeforeCurrentZoneDamage(){
        var d=duel();for(int i=0;i<d.room.zoneCenters.size();i++)d.room.zoneCenters.set(i,new double[]{-20,0});d.room.zoneCenters.set(0,new double[]{0,0});d.room.elapsed=85;place(d.bot,70,0);var b=d.room.bots.brain(d.bot);
        assertThat(d.room.bots.currentCircle().safe(d.bot.x,d.bot.z,0)).isTrue();assertThat(d.room.bots.needsRotation(d.bot,b)).isTrue();
        var expected=d.room.bots.forecast(10);d.room.zoneCenters.set(6,new double[]{80,80});assertThat(d.room.bots.forecast(10)).isEqualTo(expected);
    }
    @Test void riskWeightedPathsPreferTheSafeSideOfCoverWithoutCrossingSolids(){
        var route=BattleNavigation.path(-6,18,6,18,(x,z)->z>18?30:1);assertThat(route).isNotEmpty();double x=-6,z=18;
        for(var point:route){assertThat(BattleNavigation.clear(x,z,point[0],point[1])).isTrue();assertThat(point[1]).isLessThanOrEqualTo(18);x=point[0];z=point[1];}assertThat(x).isEqualTo(6);assertThat(z).isEqualTo(18);
    }
    @Test void behaviorLabelsAreDisclosedOnlyForTheBotBeingSpectated(){
        var d=duel();d.room.bots.brain(d.bot).mode=BattleBots.Mode.PEEK;var mapper=new JsonMapper();var alive=mapper.valueToTree(d.room.view(d.human.id,4050,false));assertThat(alive.path("players").valueStream().anyMatch(p->p.has("botIntent"))).isFalse();
        d.human.alive=false;var observed=mapper.valueToTree(d.room.view(d.human.id,4050,false));assertThat(observed.path("players").valueStream().filter(p->p.has("botIntent")).count()).isEqualTo(1);assertThat(observed.path("players").valueStream().filter(p->p.has("botIntent")).findFirst().orElseThrow().path("botIntent").asText()).isEqualTo("내다보기");
    }
}
