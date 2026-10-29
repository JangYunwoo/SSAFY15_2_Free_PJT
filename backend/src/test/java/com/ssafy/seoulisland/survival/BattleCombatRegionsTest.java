package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

class BattleCombatRegionsTest {
    final JsonMapper json=new JsonMapper();
    BattleMatch room(){var r=new BattleMatch(0,new Random(52));for(int i=0;i<4;i++){UUID id=UUID.randomUUID();r.join(id,"p"+i,json.readTree("{\"customGun\":true}"),null,0);r.attach(id,"s"+i,0);}r.start(0);r.phase="playing";r.loot.clear();return r;}
    BattleMatch.Fighter first(BattleMatch r){return r.players.values().iterator().next();}
    BattleMatch.Fighter second(BattleMatch r){return r.players.values().stream().skip(1).findFirst().orElseThrow();}
    BattleMatch.Bullet bullet(BattleMatch r,BattleMatch.Fighter owner,double[] from,double[] to,String category){var b=new BattleMatch.Bullet();b.owner=owner.id;b.category=category;b.volley=++r.nextId;b.x=from[0];b.y=from[1];b.z=from[2];b.vx=to[0]-from[0];b.vy=to[1]-from[1];b.vz=to[2]-from[2];b.life=1;b.range=BattleRules.stat(category,"range");b.damage=BattleRules.stat(category,"damage");return b;}
    @Test void headRetainsEveryWeaponDamageAndBodyHalvesItWithoutUsingCosmetics(){
        for(String category:List.of("pistol","rifle","shotgun"))for(String region:List.of("head","body")){
            var r=room();var a=first(r);var target=second(r);a.x=target.x=100;a.z=3;target.z=0;double y=BattleTerrain.height(100,0)+(region.equals("head")?1.25:.6);
            var b=bullet(r,a,new double[]{100,y,3},new double[]{100,y,-1},category);r.advance(b,1);
            assertThat(100-target.hp).as(category+" "+region).isCloseTo(b.damage*(region.equals("head")?1:.5),within(1e-9));
            assertThat(a.events.getLast()).containsEntry("region",region).containsEntry("hitRegion",region).containsEntry("headshot",region.equals("head"));
            assertThat(target.events.getLast()).containsEntry("region",region);assertThat(r.worldEvents.getLast()).containsEntry("region",region).containsEntry("category",category);
        }
    }
    @Test void bodyMultiplierAppliesAfterPowerAndRangeFalloffAndKeepsTheFiredCategory(){
        var r=room();var a=first(r);var target=second(r);a.x=target.x=100;a.z=3;target.z=0;double y=BattleTerrain.height(100,0)+.6;double[] from={100,y,3},to={100,y,-1};
        var b=bullet(r,a,from,to,"pistol");b.damage*=1.2;b.travel=BattleRules.stat("pistol","effectiveRange")+4;a.guns[0]=new BattleMatch.Gun("rifle");
        var hit=BattleHitboxes.trace(from,to,target);double distance=b.travel+4*hit.t(),effective=BattleRules.stat("pistol","effectiveRange"),falloff=Math.max(.35,1-(distance-effective)/(b.range-effective)*.65);
        r.advance(b,1);assertThat(100-target.hp).isCloseTo(b.damage*falloff*.5,within(1e-9));assertThat(a.events.getLast()).containsEntry("category","pistol");
        r.hurt(target,10,null);assertThat(target.hp).isCloseTo(90-b.damage*falloff*.5,within(1e-9));
    }
    @Test void exposedHeadIsVisibleAndHittableWhileCoveredBodyAndCrouchedCoordinatesStayProtected(){
        var r=room();var a=first(r);var target=second(r);a.x=target.x=62.75;a.z=-12.8;target.z=-15.2;a.crouched=true;
        double[] origin={a.x,BattleLocomotion.eye(a),a.z},eye={target.x,BattleLocomotion.eye(target),target.z};assertThat(BattleRules.worldHit(origin,eye)).isFinite();
        double[] clear=BattleHitboxes.visiblePoint(a,target);assertThat(clear).isNotNull();assertThat(BattleHitboxes.trace(origin,clear,target).region()).isEqualTo("head");
        var row=json.valueToTree(r.view(a.id,4000,false)).path("players").valueStream().filter(n->n.path("id").asText().equals(target.id.toString())).findFirst().orElseThrow();assertThat(row.path("visible").asBoolean()).isTrue();assertThat(row.has("x")).isTrue();
        var b=bullet(r,a,origin,clear,"pistol");r.advance(b,1);assertThat(target.hp).isEqualTo(80);
        double[] body={target.x,BattleTerrain.height(target.x,target.z)+.6,target.z};var protectedShot=bullet(r,a,origin,body,"pistol");r.advance(protectedShot,1);assertThat(target.hp).isEqualTo(80);assertThat(r.worldEvents.getLast()).containsEntry("surface","environment");
        target.crouched=true;assertThat(BattleMatch.visible(a,target)).isFalse();var hidden=json.valueToTree(r.view(a.id,4000,false)).path("players").valueStream().filter(n->n.path("id").asText().equals(target.id.toString())).findFirst().orElseThrow();assertThat(hidden.path("visible").asBoolean()).isFalse();assertThat(hidden.has("x")).isFalse();assertThat(hidden.has("hp")).isFalse();assertThat(hidden.has("prone")).isFalse();
    }
    @Test void proneHeadAndBodyVolumesRotateAndDoNotLeaveAStandingColumn(){
        var r=room();var p=first(r);p.x=100;p.z=0;p.yaw=Math.PI/2;p.prone=true;double y=BattleTerrain.height(100,0);
        assertThat(BattleHitboxes.trace(new double[]{100.85,y+.5,-2},new double[]{100.85,y+.5,2},p).region()).isEqualTo("head");
        assertThat(BattleHitboxes.trace(new double[]{99.5,y+.2,-2},new double[]{99.5,y+.2,2},p).region()).isEqualTo("body");
        assertThat(BattleHitboxes.trace(new double[]{100,y+1.2,-2},new double[]{100,y+1.2,2},p)).isNull();
    }
    @Test void sideShoulderAndForwardHandAreBodyHitsWhileTheLegsKeepTheirNarrowVolume(){
        var r=room();var p=first(r);p.x=100;p.z=0;p.yaw=0;double floor=BattleTerrain.height(100,0);
        for(boolean crouched:new boolean[]{false,true}){p.crouched=crouched;double y=floor+(crouched?.25:.75);
            assertThat(BattleHitboxes.trace(new double[]{100.44,y,2},new double[]{100.44,y,-1},p).region()).isEqualTo("body");
            assertThat(BattleHitboxes.trace(new double[]{99,y,-.4},new double[]{101,y,-.4},p).multiplier()).isEqualTo(.5);
            assertThat(BattleHitboxes.samples(p)).anyMatch(point->Math.abs(point[0]-p.x)>.4);
        }p.crouched=false;assertThat(BattleHitboxes.trace(new double[]{100.44,floor+.25,2},new double[]{100.44,floor+.25,-1},p)).isNull();
    }
    @Test void boundedVisibilitySamplesIncludeInwardHeadAndShoulderCorners(){
        var r=room();var p=first(r);p.x=100;p.z=0;p.yaw=0;
        for(String posture:List.of("standing","crouched","prone")){p.prone=posture.equals("prone");p.crouched=posture.equals("crouched");var samples=BattleHitboxes.samples(p);assertThat(samples).hasSize(40);assertThat(samples).allMatch(point->BattleHitboxes.trace(point,point,p)!=null);double headTop=BattleHitboxes.volumes(p).path("head").path("max").get(1).asDouble()+BattleTerrain.height(p.x,p.z);assertThat(samples).anyMatch(point->Math.abs(point[1]-headTop)<.001&&Math.abs(Math.abs(point[0]-p.x)-.4)<.001);}
    }
    @Test void proneInputCannotSprintVaultOrTurnExtendedHeadThroughCover(){
        var r=room();var p=first(r);p.x=100;p.z=0;p.yaw=0;r.input(p.id,1,0,-1,0,0,false,true,false,false,false,true,false,4000);BattleLocomotion.move(p,.05);
        assertThat(p.prone).isTrue();assertThat(p.z).isCloseTo(-.08,within(1e-9));assertThat(BattleLocomotion.eye(p)-BattleTerrain.height(p.x,p.z)).isCloseTo(.5,within(1e-9));assertThat(BattleLocomotion.sprint(p)).isFalse();assertThat(BattleLocomotion.plan(p)).isNull();assertThatThrownBy(()->BattleLocomotion.start(p,0)).isInstanceOf(IllegalArgumentException.class);
        p.x=59.68;p.z=-9.65;p.yaw=Math.PI/2;r.input(p.id,2,0,0,0,0,false,false,false,false,false,true,false,4050);assertThat(p.yaw).isCloseTo(Math.PI/2,within(1e-9));
        p.prone=false;p.yaw=0;r.input(p.id,3,0,0,0,0,false,false,false,false,false,true,false,4100);assertThat(p.prone).isFalse();
        p.x=109;p.z=0;p.yaw=Math.PI/2;assertThat(BattleLocomotion.postureBlocked(p,p.x,p.z,p.yaw,true,false)).isTrue();
    }
    @Test void lowCeilingPreventsProneReleaseUntilBothBodyAndHeadHaveClearance(){
        var r=room();var p=first(r);var ceiling=BattleObstacles.ALL.stream().filter(s->Math.abs(s.x-59.68)<.01&&Math.abs(s.z+11)<.01).findFirst().orElseThrow();
        p.x=ceiling.x;p.z=ceiling.z;p.yaw=0;p.prone=true;
        var low=ceilingAt(ceiling,BattleTerrain.height(p.x,p.z)+1);var higher=ceilingAt(ceiling,BattleTerrain.height(p.x,p.z)+1.2);
        replaceGridSolid(ceiling,low);
        try{
            assertThat(BattleLocomotion.postureBlocked(p,p.x,p.z,p.yaw,true,false)).isFalse();BattleLocomotion.posture(p,false,false,0);assertThat(p.prone).isTrue();assertThat(p.crouched).isFalse();
            replaceGridSolid(low,higher);BattleLocomotion.posture(p,false,false,0);assertThat(p.prone).isFalse();assertThat(p.crouched).isTrue();
        }finally{replaceGridSolid(low,ceiling);replaceGridSolid(higher,ceiling);}
    }
    static BattleObstacles.Solid ceilingAt(BattleObstacles.Solid source,double baseY){
        var mapper=new JsonMapper();return new BattleObstacles.Solid(mapper.readTree(mapper.writeValueAsString(BattleMatch.map("x",source.x,"z",source.z,"baseY",baseY,"width",source.w*2,"depth",source.d*2,"height",1,"planes",source.planes,"footprintPlanes",source.foot))));
    }
    static void replaceGridSolid(BattleObstacles.Solid original,BattleObstacles.Solid replacement){
        for(var cell:BattleObstacles.GRID.values())cell.replaceAll(solid->solid==original?replacement:solid);
    }
    @Test void botsChooseAClearExposedPointInsteadOfShootingTheBlockedEye(){
        var r=room();var a=first(r);var target=second(r);a.x=target.x=62.75;a.z=-12.8;target.z=-15.2;a.crouched=true;a.yaw=0;var bots=new BattleBots(r);assertThat(bots.canSee(a,target)).isTrue();
        var point=BattleHitboxes.visiblePoint(a,target);assertThat(BattleRules.worldHit(new double[]{a.x,BattleLocomotion.eye(a),a.z},point)).isNotFinite();
        target.crouched=true;assertThat(bots.canSee(a,target)).isFalse();
    }
    @Test void hiddenEnemyProjectileCoordinatesAreOmittedButOwnAndNewlyExposedProjectilesRemain(){
        var r=room();var viewer=first(r);var enemy=second(r);viewer.x=62.75;viewer.z=-12.8;viewer.crouched=true;enemy.x=63.75;enemy.z=-16;enemy.crouched=true;
        assertThat(BattleMatch.visible(viewer,enemy)).isFalse();double[] hiddenPoint={enemy.x,BattleLocomotion.eye(enemy),enemy.z};
        var hidden=bullet(r,enemy,hiddenPoint,new double[]{enemy.x,hiddenPoint[1],enemy.z+1},"pistol");hidden.id=1;
        var own=bullet(r,viewer,hiddenPoint,new double[]{enemy.x,hiddenPoint[1],enemy.z+1},"pistol");own.id=2;
        var exposed=bullet(r,enemy,new double[]{viewer.x,BattleLocomotion.eye(viewer),viewer.z+.5},new double[]{viewer.x,BattleLocomotion.eye(viewer),viewer.z+1},"pistol");exposed.id=3;
        r.bullets.addAll(List.of(hidden,own,exposed));var view=json.valueToTree(r.view(viewer.id,4000,false));
        assertThat(view.path("bullets").valueStream().map(node->node.path("id").asInt()).toList()).containsExactly(2,3);
        var hiddenPlayer=view.path("players").valueStream().filter(node->node.path("id").asText().equals(enemy.id.toString())).findFirst().orElseThrow();assertThat(hiddenPlayer.path("visible").asBoolean()).isFalse();assertThat(hiddenPlayer.has("x")).isFalse();
    }
}
