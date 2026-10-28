package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

class BattleTerrainTest {
    @Test void authoredSurfaceHasReliefAndSharedVersion(){
        assertThat(BattleTerrain.GRID).isEqualTo(441);assertThat(BattleTerrain.STEP).isEqualTo(.5);
        assertThat(Arrays.stream(BattleTerrain.HEIGHTS).max().orElseThrow()-Arrays.stream(BattleTerrain.HEIGHTS).min().orElseThrow()).isGreaterThan(2);
        assertThat(BattleTerrain.VERSION).isEqualTo(BattleRules.DATA.path("map").path("terrain").path("version").asText());
        assertThat(BattleTerrain.height(80,0)).isCloseTo(.17838,within(.01));
    }
    @Test void terrainIntersectionStopsAtSurfaceFromEveryDirection(){
        for(double x:new double[]{-80,-12.25,0,56.6,108})for(double z:new double[]{-80,-.25,18.5,80}){
            double h=BattleTerrain.height(x,z),t=BattleTerrain.groundHit(new double[]{x,h+2,z},new double[]{x,h-2,z});
            assertThat(t).isCloseTo(.5,within(1e-8));
            assertThat(BattleTerrain.groundHit(new double[]{x,h+.1,z},new double[]{x,h+2,z})).isInfinite();
        }
    }
    @Test void grazingRayCannotSkipHillBetweenAboveGroundEndpoints(){
        // A low chord through the highest authored ridge, both endpoints above ground.
        int peak=0;for(int i=1;i<BattleTerrain.HEIGHTS.length;i++)if(BattleTerrain.HEIGHTS[i]>BattleTerrain.HEIGHTS[peak])peak=i;
        double x=BattleTerrain.OX+(peak%BattleTerrain.GRID)*.5,z=BattleTerrain.OZ+(peak/BattleTerrain.GRID)*.5,y=BattleTerrain.HEIGHTS[peak]-.025;
        double[] a={x-12,y,z},b={x+12,y,z};
        assertThat(BattleTerrain.groundHit(a,b)).isFinite();
        double t=BattleTerrain.groundHit(a,b);assertThat(t).isBetween(0.0,1.0);
        assertThat(BattleTerrain.clearance(a,b,t)).isCloseTo(0,within(1e-6));
    }
    @Test void coverCollisionUsesAuthoredSeatInsteadOfZero(){
        var c=BattleRules.DATA.path("map").path("covers").get(0);double x=c.path("x").asDouble(),z=c.path("z").asDouble(),h=BattleTerrain.height(x,z);
        assertThat(BattleRules.coverHit(new double[]{x-5,h+.5,z},new double[]{x+5,h+.5,z})).isFinite();
        assertThat(BattleRules.coverHit(new double[]{x-5,h+2.3,z},new double[]{x+5,h+2.3,z})).isInfinite();
    }
    BattleMatch practice(){var r=new BattleMatch(1000,new Random(17));var id=UUID.randomUUID();r.join(id,"terrain",new JsonMapper().readTree("{}"),null,1000);r.attach(id,"local",1000);r.addPracticeBots(1000);r.start(1000);r.tick(4050);return r;}
    @Test void snapshotsAndShotsUseSurfaceAndCosmeticEventsDoNotGrantHealth(){
        var r=practice();var p=r.member(r.host);p.x=70;p.z=70;p.guns[0]=new BattleMatch.Gun("rifle");r.shoot(p);
        assertThat(r.bullets.getFirst().y).isEqualTo(BattleTerrain.height(p.x,p.z)+1.25);
        var json=new JsonMapper().valueToTree(r.view(p.id,r.lastStep,true));assertThat(json.path("mapVersion").asText()).isEqualTo(BattleTerrain.VERSION);
        var own=json.path("players").valueStream().filter(v->v.path("id").asText().equals(p.id.toString())).findFirst().orElseThrow();assertThat(own.path("y").asDouble()).isEqualTo(BattleTerrain.height(p.x,p.z));
        assertThat(json.path("effects").valueStream().anyMatch(v->v.path("type").asText().equals("shot"))).isTrue();assertThat(p.hp).isEqualTo(100);
    }
    @Test void downwardProjectileHitsGroundAndNeverDamagesBelowIt(){
        var r=practice();var p=r.member(r.host);p.x=70;p.z=70;p.guns[0]=new BattleMatch.Gun("pistol");p.pitch=-1;r.shoot(p);var shot=r.bullets.getFirst();
        for(int i=0;i<10&&shot.life>0;i++)r.advance(shot,.05);
        assertThat(shot.life).isLessThanOrEqualTo(0);assertThat(r.worldEvents).anyMatch(e->e.get("type").equals("impact")&&e.get("surface").equals("environment"));
    }
    @Test void botAimsUsingRelativeElevationAndKeepsNormalNavigation(){
        var r=practice();var human=r.member(r.host);var bot=r.players.values().stream().filter(p->p.bot).findFirst().orElseThrow();
        human.x=80;human.z=0;bot.x=70;bot.z=0;bot.guns[0]=new BattleMatch.Gun("rifle");
        var brain=new BattleBots.Brain();brain.enemy=human.id;brain.goalX=human.x;brain.goalZ=human.z;brain.seenAt=0;
        double[] origin={bot.x,BattleLocomotion.eye(bot),bot.z},aim=r.bots.aimPoint(bot,human);assertThat(aim).as("a clear authored body region must be available across the slope").isNotNull();
        assertThat(BattleRules.worldHit(origin,aim)).isNotFinite();assertThat(BattleHitboxes.trace(origin,aim,human)).isNotNull();
        assertThat(Math.abs(BattleTerrain.height(human.x,human.z)-BattleTerrain.height(bot.x,bot.z))).isGreaterThan(.05);
        double horizontal=Math.hypot(aim[0]-bot.x,aim[2]-bot.z),recoil=BattleRules.stat("rifle","recoilPitch");
        double expected=Math.atan2(aim[1]-origin[1],horizontal)-recoil,before=Math.hypot(human.x-bot.x,human.z-bot.z);
        r.bots.drive(bot,brain,5000);
        assertThat(bot.pitch).isCloseTo(expected,within(1e-8));
        // Reconstruct the recoil-corrected shot at the selected point's horizontal distance.
        double[] reached={origin[0]+Math.sin(bot.yaw)*horizontal,origin[1]+Math.tan(bot.pitch+recoil)*horizontal,origin[2]-Math.cos(bot.yaw)*horizontal};
        assertThat(reached).containsExactly(aim,within(1e-8));
        BattleLocomotion.move(bot,.05);assertThat(Math.hypot(human.x-bot.x,human.z-bot.z)).isLessThan(before);assertThat(BattleRules.walkable(bot.x,bot.z)).isTrue();
    }
    @Test void laterSupplyAndHealingEventsFollowAuthoritativeCommits(){
        var r=practice();r.bots=null;for(var p:r.players.values()){p.x=0;p.z=0;BattleMatch.stop(p);}
        r.elapsed=149.98;int before=r.loot.size();r.step(.05,r.lastStep+50);
        assertThat(r.supplies).contains(150);assertThat(r.loot).hasSize(before+7);assertThat(r.worldEvents).anyMatch(e->e.get("type").equals("supply"));
        var p=r.member(r.host);p.hp=50;p.heals=1;p.healUntil=r.lastStep+100;
        r.step(.05,r.lastStep+50);assertThat(p.hp).isEqualTo(50);assertThat(p.events).noneMatch(e->e.get("type").equals("healComplete"));
        r.step(.05,r.lastStep+100);assertThat(p.hp).isEqualTo(85);assertThat(p.heals).isZero();assertThat(p.events).anyMatch(e->e.get("type").equals("healComplete"));
    }
    @Test void effectsBehindCoverAreNotBroadcastToAnUninvolvedPlayer(){
        var r=practice();var human=r.member(r.host);var bot=r.players.values().stream().filter(p->p.bot).findFirst().orElseThrow();human.x=-5;human.z=18;bot.x=5;bot.z=18;
        r.visual("shot","actor",bot.id,"category","rifle","x",bot.x,"y",BattleTerrain.height(bot.x,bot.z)+1.25,"z",bot.z);
        var json=new JsonMapper().valueToTree(r.view(human.id,r.lastStep,false));
        assertThat(json.path("effects").valueStream().anyMatch(e->e.path("actor").asText().equals(bot.id.toString()))).isFalse();
    }
}
