package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

class BattlePacingTest {
    final JsonMapper json=new JsonMapper();
    BattleMatch room(){var r=new BattleMatch(1000,new Random(31));for(int i=0;i<4;i++){UUID id=UUID.randomUUID();r.join(id,"p"+i,json.readTree("{}"),null,1000);r.attach(id,"s"+i,1000);}r.start(1000);r.tick(4050);return r;}
    BattleMatch.Fighter first(BattleMatch r){return r.players.values().iterator().next();}
    @Test void startingGunRemainsGroundLootAndGrantsTwoReserveMagazinesOnlyOnce(){
        var r=room();var p=first(r);assertThat(p.gun()).isNull();assertThat(p.ammo.values()).allMatch(n->n==0);var gun=r.loot.stream().filter(i->i.type.equals("gun")&&i.category.equals("pistol")).findFirst().orElseThrow();p.x=gun.x;p.z=gun.z;r.pickup(p,gun.id);assertThat(p.gun().magazine).isEqualTo(8);assertThat(p.ammo.get("pistol")).isEqualTo(16);assertThat(p.telemetry.firstWeaponAt).isEqualTo(r.elapsed);assertThatThrownBy(()->r.pickup(p,gun.id)).isInstanceOf(IllegalArgumentException.class);
    }
    @Test void eliminationConservesRemainingReserveAsAccessibleLootWithoutDuplicatingIt(){
        var r=room();var p=first(r);r.loot.clear();p.x=59.68;p.z=-11;p.guns[0]=new BattleMatch.Gun("rifle");p.ammo.put("rifle",37);p.ammo.put("pistol",11);r.hurt(p,100,null);assertThat(r.loot.stream().filter(i->i.type.equals("ammo")).mapToInt(i->i.amount).sum()).isEqualTo(48);assertThat(p.ammo.values()).allMatch(n->n==0);assertThat(r.loot).allMatch(i->BattleRules.walkable(i.x,i.z));int count=r.loot.size();r.eliminate(p);assertThat(r.loot).hasSize(count);
    }
    @Test void allThreeAmmoTypesAreProvidedByThePublicSupply(){
        var r=room();r.elapsed=150*r.scale-.025;r.loot.clear();r.step(.05,r.lastStep+50);assertThat(r.supplies).contains(150);assertThat(r.loot).hasSize(7);for(String category:List.of("pistol","rifle","shotgun"))assertThat(r.loot).anyMatch(i->i.type.equals("ammo")&&i.category.equals(category)&&i.amount==BattleMatch.ammoPack(category));
    }
    @Test void zoneScheduleIsContinuousWithShorterHoldsAndSlowerEarlyDamage(){
        double end=0,radius=110,holds=0;for(var row:BattleRules.DATA.path("zone")){assertThat(row.path("start").asDouble()).isEqualTo(end);assertThat(row.path("from").asDouble()).isEqualTo(radius);assertThat(row.path("to").asDouble()).isLessThanOrEqualTo(radius);end=row.path("end").asDouble();if(row.path("from").asDouble()==row.path("to").asDouble())holds+=end-row.path("start").asDouble();radius=row.path("to").asDouble();}assertThat(end).isEqualTo(480);assertThat(radius).isZero();assertThat(holds).isEqualTo(200);assertThat(BattleRules.zone(20,1)[1]).isEqualTo(1);
    }
    @Test void shotgunHasTwoShotCloseRangeThreatButOneVolleyIsNotOneKill(){
        var r=room();r.loot.clear();var p=first(r);var target=r.players.values().stream().skip(1).findFirst().orElseThrow();p.x=target.x=100;p.z=2;target.z=0;p.yaw=0;p.guns[0]=new BattleMatch.Gun("shotgun");r.shoot(p);for(var b:r.bullets)r.advance(b,.05);assertThat(target.hp).isCloseTo(46,within(1e-9));assertThat(p.telemetry.shotsFired).isEqualTo(1);assertThat(p.telemetry.shotsHit).isEqualTo(1);r.bullets.clear();r.shoot(p);for(var b:r.bullets)r.advance(b,.05);assertThat(target.alive).isFalse();assertThat(p.telemetry.shotsHit).isEqualTo(2);assertThat(p.damage).isEqualTo(100);
    }
    @Test void rifleBurstReturnsToItsTighterFirstShotAfterRelease(){
        var gun=new BattleMatch.Gun("rifle");double first=gun.shotSpread(1);for(int i=1;i<12;i++)gun.shotSpread(1+i*.18);assertThat(gun.shotSpread(3.16)).isCloseTo(first*2.2,within(1e-9));assertThat(gun.shotSpread(3.6)).isEqualTo(first);assertThat(first).isLessThan(.018);
    }
    @Test void ownerMetricsDistinguishCombatFromZoneAndFreezeAtElimination(){
        var r=room();var p=first(r);var other=r.players.values().stream().skip(1).findFirst().orElseThrow();r.elapsed=5;r.hurt(p,20,other);assertThat(p.telemetry.firstCombatAt).isEqualTo(5);r.elapsed=8;r.hurt(p,100,null);var t=json.valueToTree(r.view(p.id,8050,false)).path("telemetry");assertThat(t.path("cause").asText()).isEqualTo("zone");assertThat(t.path("combatDamageTaken").asDouble()).isEqualTo(20);assertThat(t.path("zoneDamageTaken").asDouble()).isEqualTo(80);r.elapsed=80;assertThat(json.valueToTree(r.view(p.id,80050,false)).path("telemetry")).isEqualTo(t);assertThat(t.has("x")).isFalse();assertThat(t.has("source")).isFalse();assertThat(json.valueToTree(r.view(other.id,80050,false)).path("players").valueStream().anyMatch(n->n.has("telemetry"))).isFalse();
    }
    @Test void outOfAmmoTimeRequiresBothOwnedSlotsToBeUnusable(){
        var r=room();var p=first(r);p.x=100;p.z=0;p.guns[0]=new BattleMatch.Gun("pistol");p.guns[0].magazine=0;p.guns[1]=new BattleMatch.Gun("rifle");r.step(.05,4100);assertThat(p.telemetry.drySeconds).isZero();p.guns[1].magazine=0;r.step(.05,4150);assertThat(p.telemetry.drySeconds).isEqualTo(.05);
    }
    @Test void dryBotSeeksVisibleSafeAmmoInsteadOfWaitingAtCover(){
        var r=new BattleMatch(1000,new Random(4));UUID id=UUID.randomUUID();r.join(id,"human",json.readTree("{}"),null,1000);r.attach(id,"s",1000);r.addPracticeBots(1000);r.start(1000);r.phase="playing";r.loot.clear();var bot=r.players.values().stream().filter(p->p.bot).findFirst().orElseThrow();bot.x=100;bot.z=0;bot.yaw=Math.PI/2;bot.guns[0]=new BattleMatch.Gun("pistol");bot.gun().magazine=0;r.add("ammo",100,-3,"pistol",24);r.bots.decide(bot,r.bots.brain(bot),4050);assertThat(r.bots.brain(bot).mode).isEqualTo(BattleBots.Mode.REARM);
    }
}
