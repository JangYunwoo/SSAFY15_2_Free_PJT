package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

class BattleMatchTest {
    BattleMatch room(){
        BattleMatch r=new BattleMatch(1_000,new Random(7));
        for(int i=0;i<4;i++){UUID id=UUID.randomUUID();r.join(id,"주민"+i,new JsonMapper().readTree("{}"),null,1_000);r.attach(id,"socket"+i,1_000);}
        r.start(1_000);r.tick(4_050);return r;
    }
    BattleMatch.Fighter first(BattleMatch r){return r.players.values().iterator().next();}
    @Test void privateHurtFeedbackContainsOnlyDamageCauseAndApproximateDirection(){
        var r=room();var target=first(r);var source=r.players.values().stream().skip(1).findFirst().orElseThrow();
        target.events.clear();source.events.clear();target.x=0;target.z=0;source.x=10;source.z=0;
        r.hurt(target,20,source);var combat=target.events.getLast();
        assertThat(combat).containsEntry("cause","combat").containsEntry("damage",20.0).containsEntry("bearing",Math.PI/2);
        assertThat(combat).doesNotContainKeys("x","z","source","actor","target");assertThat(source.events).isEmpty();
        r.hurt(target,1,null);var zone=target.events.getLast();
        assertThat(zone).containsEntry("cause","zone").containsEntry("damage",1.0).doesNotContainKey("bearing");
    }
    void advance(BattleMatch r,int ms){for(int i=0;i<ms;i+=50)r.tick(r.lastStep+50);}
    void pick(BattleMatch r,BattleMatch.Fighter p,BattleMatch.Item item){p.x=item.x;p.z=item.z;r.action(p.id,"pickup",item.id,"","",r.lastStep);}
    @Test void emptyStartHasNoWeaponAmmoHealingOrChipAndIndependentFirstLoot(){
        var r=room();assertThat(r.phase).isEqualTo("playing");assertThat(r.scale).isEqualTo(.75);
        for(var p:r.players.values()){
            assertThat(p.gun()).isNull();assertThat(p.ammo.values()).allMatch(v->v==0);assertThat(p.heals).isZero();
            assertThat(r.loot).anyMatch(i->i.type.equals("gun")&&Math.hypot(i.x-p.x,i.z-p.z)<=12);
        }
        assertThat(r.players.values().stream().map(p->List.of(p.x,p.z)).distinct().count()).isEqualTo(4);
        var p=first(r);r.input(p.id,1,0,0,p.yaw,0,true,r.lastStep);advance(r,50);assertThat(r.bullets).isEmpty();
    }
    @Test void categoryDamageAndRangeAreIndependentOfCosmeticArt(){
        var r=room();var p=first(r);p.guns[0]=new BattleMatch.Gun("pistol");p.x=70;p.z=70;p.yaw=0;
        r.shoot(p);var shot=r.bullets.getFirst();
        assertThat(shot.damage).isEqualTo(20);assertThat(shot.x).isEqualTo(70);assertThat(shot.y).isEqualTo(BattleTerrain.height(70,70)+1.25);assertThat(shot.range).isEqualTo(60);
        assertThat(p.gun().magazine).isEqualTo(7);
        assertThat(new BattleMatch.Gun("shotgun").damage()).isEqualTo(9);
    }
    @Test void dropPickupPreservesGunStateWithoutManufacturingAmmo(){
        var r=room();var p=first(r);var item=r.loot.stream().filter(i->i.type.equals("gun")&&i.category.equals("pistol")).findFirst().orElseThrow();
        pick(r,p,item);var gun=p.gun();gun.magazine=3;int before=p.ammo.get("pistol");
        r.action(p.id,"drop",-1,"","",r.lastStep);var dropped=r.loot.stream().filter(i->i.gun==gun).findFirst().orElseThrow();
        pick(r,p,dropped);assertThat(p.gun()).isSameAs(gun);assertThat(gun.magazine).isEqualTo(3);assertThat(p.ammo.get("pistol")).isEqualTo(before);
    }
    @Test void twoConcurrentPickupsHaveExactlyOneOwner() throws Exception {
        var r=room();var ps=new ArrayList<>(r.players.values());var item=r.loot.stream().filter(i->i.type.equals("gun")).findFirst().orElseThrow();
        for(var p:ps.subList(0,2)){p.x=item.x;p.z=item.z;}
        try(var pool=Executors.newFixedThreadPool(2)){
            CountDownLatch start=new CountDownLatch(1);
            var tasks=ps.subList(0,2).stream().map(p->pool.submit(()->{start.await();try{r.action(p.id,"pickup",item.id,"","",r.lastStep);return true;}catch(IllegalArgumentException e){return false;}})).toList();
            start.countDown();int success=0;for(var f:tasks)if(f.get(3,TimeUnit.SECONDS))success++;
            assertThat(success).isEqualTo(1);assertThat(ps.stream().filter(p->p.gun()==item.gun).count()).isEqualTo(1);
        }
    }
    @Test void reloadConsumesOnlyNeededReserveAndHealingCancelsOnMovement(){
        var r=room();var p=first(r);p.guns[0]=new BattleMatch.Gun("pistol");p.gun().magazine=2;p.ammo.put("pistol",4);
        r.action(p.id,"reload",-1,"","",r.lastStep);advance(r,1_450);assertThat(p.gun().magazine).isEqualTo(6);assertThat(p.ammo.get("pistol")).isZero();
        p.hp=50;p.heals=1;r.action(p.id,"heal",-1,"","",r.lastStep);r.input(p.id,1,1,0,0,0,false,r.lastStep);advance(r,3_100);
        assertThat(p.hp).isEqualTo(50);assertThat(p.heals).isEqualTo(1);
    }
    @Test void upgradeActionsAndChipLootAreRemoved(){
        var r=room();var p=first(r);p.guns[0]=new BattleMatch.Gun("pistol");
        assertThatThrownBy(()->r.action(p.id,"upgradeOpen",-1,"","",r.lastStep)).hasMessageContaining("알 수 없는 조작");
        assertThatThrownBy(()->r.action(p.id,"upgrade",-1,"old","power",r.lastStep)).hasMessageContaining("알 수 없는 조작");
        assertThat(r.loot).noneMatch(item->item.type.equals("chip"));
        assertThat(new JsonMapper().valueToTree(p.gun().view()).has("mods")).isFalse();
    }
    @Test void eliminationFeedNamesKillerVictimAndWeaponForEveryParticipant(){
        var r=room();var fighters=new ArrayList<>(r.players.values());var killer=fighters.get(0);var victim=fighters.get(1);var viewer=fighters.get(2);killer.guns[0]=new BattleMatch.Gun("rifle");
        r.hurt(victim,100,killer,"rifle",12);
        var own=new JsonMapper().valueToTree(r.view(killer.id,6_000,false)).path("events");
        var seen=new JsonMapper().valueToTree(r.view(viewer.id,6_000,false)).path("events");
        for(var events:List.of(own,seen)){var event=events.valueStream().filter(row->row.path("type").asText().equals("elimination")).findFirst().orElseThrow();assertThat(event.path("killer").asText()).isEqualTo(killer.name);assertThat(event.path("victim").asText()).isEqualTo(victim.name);assertThat(event.path("weapon").asText()).isEqualTo("rifle");assertThat(event.path("cause").asText()).isEqualTo("combat");}
    }
    @Test void sequenceRejectsReplayAndLateInputExpires(){
        var r=room();var p=first(r);double x=p.x;r.input(p.id,4,1,0,0,0,false,r.lastStep);r.input(p.id,3,-1,0,0,0,false,r.lastStep);
        advance(r,50);assertThat(p.x).isGreaterThan(x);assertThat(p.processedSeq).isEqualTo(4);
        advance(r,400);double stopped=p.x;advance(r,500);assertThat(p.x).isEqualTo(stopped);
        r.input(p.id,5,Double.NaN,0,0,0,true,r.lastStep);assertThat(p.lastSeq).isEqualTo(4);
    }
    @Test void coverBlocksProjectileAndHiddenEnemyStateIsNotBroadcast(){
        var r=room();var ps=new ArrayList<>(r.players.values());var a=ps.get(0);var b=ps.get(1);a.x=-5;a.z=18;b.x=5;b.z=18;
        var json=new JsonMapper().valueToTree(r.view(a.id,r.lastStep,false));
        for(var p:json.path("players"))if(p.path("id").asText().equals(b.id.toString())){assertThat(p.path("visible").asBoolean()).isFalse();assertThat(p.has("x")).isFalse();assertThat(p.has("hp")).isFalse();}
        assertThat(BattleRules.coverHit(new double[]{-5,1.25,18},new double[]{5,1.25,18})).isFinite();
    }
    @Test void telemetryIsSentOnlyWhenThePlayerNeedsAResult(){
        var r=room();var p=first(r);var playing=new JsonMapper().valueToTree(r.view(p.id,r.lastStep,false));
        assertThat(playing.has("telemetry")).isFalse();
        r.hurt(p,100,null);var eliminated=new JsonMapper().valueToTree(r.view(p.id,r.lastStep,false));
        assertThat(eliminated.path("telemetry").path("cause").asText()).isEqualTo("zone");
    }
    @Test void simultaneousLastDeathsShareFirstPlaceAndNoArbitraryWinner(){
        var r=room();var ps=new ArrayList<>(r.players.values());for(int i=0;i<2;i++){ps.get(i).alive=false;ps.get(i).placement=3;}
        r.hurt(ps.get(2),100,null);r.hurt(ps.get(3),100,null);r.resolveDeaths(r.lastStep);
        assertThat(r.phase).isEqualTo("finished");assertThat(ps.get(2).placement).isEqualTo(1);assertThat(ps.get(3).placement).isEqualTo(1);
    }
    @Test void teamModeBlocksFriendlyDamageAndFinishesForTheLastServerAssignedTeam(){
        var r=new BattleMatch(1_000,new Random(7));r.gameMode="team";
        for(int i=0;i<4;i++){UUID id=UUID.randomUUID();r.join(id,"팀원"+i,new JsonMapper().readTree("{}"),null,1_000);r.attach(id,"team-socket"+i,1_000);}r.start(1_000);r.tick(4_050);
        var one=r.players.values().stream().filter(p->p.team==1).toList();var two=r.players.values().stream().filter(p->p.team==2).toList();
        r.hurt(one.get(1),40,one.getFirst());assertThat(one.get(1).hp).isEqualTo(100);
        r.hurt(one.get(1),100,two.getFirst());r.resolveDeaths(r.lastStep);var spectator=new JsonMapper().valueToTree(r.view(one.get(1).id,r.lastStep,false));assertThat(spectator.path("observer").asText()).isEqualTo(one.getFirst().id.toString());
        for(var target:two)r.hurt(target,100,one.getFirst());r.resolveDeaths(r.lastStep);
        assertThat(r.phase).isEqualTo("finished");assertThat(one).allMatch(p->p.placement==1);assertThat(two).allMatch(p->p.placement==2);
        var view=new JsonMapper().valueToTree(r.view(one.getFirst().id,r.lastStep,true));assertThat(view.path("gameMode").asText()).isEqualTo("team");assertThat(view.path("players").get(1).has("team")).isTrue();
    }
    @Test void disconnectLeavesVulnerableBodyAndExpiresWithoutReset(){
        var r=room();var p=first(r);p.hp=37;r.detach(p.id,p.socket,r.lastStep);
        assertThat(p.alive).isTrue();r.attach(p.id,"new",r.lastStep+100);assertThat(p.hp).isEqualTo(37);
        r.detach(p.id,"new",r.lastStep);advance(r,30_050);assertThat(p.alive).isFalse();assertThat(p.left).isTrue();
        assertThatThrownBy(()->r.attach(p.id,"late",r.lastStep)).isInstanceOf(IllegalArgumentException.class);
    }
    @Test void fivePlayersUseFiveSeparateSpawnsAndFullDuration(){
        var r=new BattleMatch(1_000,new Random(1));for(int i=0;i<5;i++){UUID id=UUID.randomUUID();r.join(id,"p",new JsonMapper().readTree("{}"),null,1_000);r.attach(id,"s"+i,1_000);}
        r.start(1_000);assertThat(r.scale).isEqualTo(1);assertThat(r.players.values().stream().map(p->List.of(p.x,p.z)).distinct().count()).isEqualTo(5);
    }
    @Test void plannedCirclesStayInsidePreviousCircleAndEndOnWalkableGround(){
        var r=room();double x=0,z=0;int i=0;
        for(var row:BattleRules.DATA.path("zone")){
            double[] next=r.zoneCenters.get(i++);
            assertThat(Math.hypot(next[0]-x,next[1]-z)+row.path("to").asDouble()*r.scale).isLessThanOrEqualTo(row.path("from").asDouble()*r.scale+1e-8);
            assertThat(BattleRules.walkable(next[0],next[1])).isTrue();x=next[0];z=next[1];
        }
        r.elapsed=80*r.scale;double[] center=r.zoneCenter();double radius=BattleRules.zone(r.elapsed,r.scale)[0];
        var p=first(r);p.x=center[0];p.z=center[1];p.hp=100;r.step(.05,r.lastStep+50);assertThat(p.hp).isEqualTo(100);
        p.x=center[0]+radius+5;p.z=center[1];r.step(.05,r.lastStep+100);assertThat(p.hp).isLessThan(100);
        var json=new JsonMapper().valueToTree(r.view(p.id,r.lastStep,false));assertThat(json.path("nextZone").isObject()).isTrue();
    }
    @Test void rifleSustainedFireWidensSpreadAndRestRestoresItWithoutAffectingOtherCategories(){
        var rifle=new BattleMatch.Gun("rifle");double first=rifle.shotSpread(1);
        for(int i=1;i<8;i++)rifle.shotSpread(1+i*.18);
        assertThat(rifle.shotSpread(2.44)).isEqualTo(first*2.2);
        assertThat(rifle.shotSpread(3)).isEqualTo(first);
        var pistol=new BattleMatch.Gun("pistol");assertThat(pistol.shotSpread(1)).isEqualTo(pistol.shotSpread(1.1));
    }

    // ---- 끝난 이유 (5번 추가할 일 1장 A-1 · 2장 B-2) ----
    @Test void lastStandingEndsWithLastStandingReason(){
        var r=room();var ps=new ArrayList<>(r.players.values());assertThat(r.endReason).isNull();
        for(int i=1;i<4;i++)r.hurt(ps.get(i),100,ps.getFirst());r.resolveDeaths(r.lastStep);
        assertThat(r.phase).isEqualTo("finished");assertThat(r.endReason).isEqualTo("last_standing");assertThat(ps.getFirst().placement).isEqualTo(1);
    }
    @Test void teamLastStandingAlsoRecordsLastStanding(){
        var r=new BattleMatch(1_000,new Random(7));r.gameMode="team";
        for(int i=0;i<4;i++){UUID id=UUID.randomUUID();r.join(id,"팀원"+i,new JsonMapper().readTree("{}"),null,1_000);r.attach(id,"t"+i,1_000);}r.start(1_000);r.tick(4_050);
        var one=r.players.values().stream().filter(p->p.team==1).toList();var two=r.players.values().stream().filter(p->p.team==2).toList();
        for(var target:two)r.hurt(target,100,one.getFirst());r.resolveDeaths(r.lastStep);
        assertThat(r.phase).isEqualTo("finished");assertThat(r.endReason).isEqualTo("last_standing");
    }
    @Test void fivePlayerRoomEndsAt480SecondsWithTimeLimit(){
        var r=new BattleMatch(1_000,new Random(1));for(int i=0;i<5;i++){UUID id=UUID.randomUUID();r.join(id,"p",new JsonMapper().readTree("{}"),null,1_000);r.attach(id,"s"+i,1_000);}
        r.start(1_000);r.tick(4_050);for(var p:r.players.values())p.hp=1e9;
        r.elapsed=479.9;advance(r,50);assertThat(r.phase).isEqualTo("playing");assertThat(r.endReason).isNull();
        advance(r,100);assertThat(r.phase).isEqualTo("finished");assertThat(r.endReason).isEqualTo("time_limit");assertThat(r.elapsed).isBetween(480.0,480.2);
    }
    @Test void fourPlayerRoomEndsAt360SecondsWithTimeLimit(){
        var r=room();assertThat(r.scale).isEqualTo(.75);for(var p:r.players.values())p.hp=1e9;
        r.elapsed=359.9;advance(r,50);assertThat(r.phase).isEqualTo("playing");
        advance(r,100);assertThat(r.phase).isEqualTo("finished");assertThat(r.endReason).isEqualTo("time_limit");assertThat(r.elapsed).isBetween(360.0,360.2);
    }
}
