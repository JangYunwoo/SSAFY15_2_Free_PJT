package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

class BattleMobilityTest {
    final JsonMapper json=new JsonMapper();
    BattleMatch room(){var r=new BattleMatch(0,new Random(23));for(int i=0;i<4;i++){UUID id=UUID.randomUUID();r.join(id,"p"+i,json.readTree("{}"),null,0);r.attach(id,"s"+i,0);}r.start(0);r.phase="playing";r.loot.clear();var p=r.players.values().iterator().next();p.x=100;p.z=0;p.yaw=0;return r;}
    BattleMatch.Fighter player(BattleMatch r){return r.players.values().iterator().next();}
    void input(BattleMatch r,BattleMatch.Fighter p,boolean sprint,boolean crouch,boolean aim,boolean fire){r.input(p.id,p.lastSeq+1,0,-1,0,0,fire,sprint,crouch,aim,true,4000);}
    @Test void runningCrouchingAndDiagonalInputUseServerCapsAndCombatCancelsRunning(){
        var r=room();var p=player(r);input(r,p,true,false,false,false);BattleLocomotion.move(p,.05);assertThat(p.z).isCloseTo(-.38,within(1e-9));
        p.z=0;input(r,p,true,true,false,false);BattleLocomotion.move(p,.05);assertThat(p.z).isCloseTo(-.14,within(1e-9));assertThat(BattleLocomotion.eye(p)-BattleTerrain.height(p.x,p.z)).isCloseTo(.8,within(1e-9));
        p.z=0;input(r,p,true,false,true,false);BattleLocomotion.move(p,.05);assertThat(p.z).isCloseTo(-.26,within(1e-9));
        input(r,p,true,false,false,true);assertThat(BattleLocomotion.sprint(p)).isFalse();p.fire=false;p.reloadUntil=5000;assertThat(BattleLocomotion.sprint(p)).isFalse();
        p.reloadUntil=0;p.ix=1;p.iz=-1;double x=p.x,z=p.z;BattleLocomotion.move(p,.05);assertThat(Math.hypot(p.x-x,p.z-z)).isCloseTo(.38,within(1e-9));
    }
    @Test void crouchingChangesActualBulletHitboxAndMuzzleHeight(){
        var r=room();var shooter=player(r);var target=r.players.values().stream().skip(1).findFirst().orElseThrow();shooter.guns[0]=new BattleMatch.Gun("pistol");shooter.x=target.x=100;shooter.z=8;target.z=0;target.crouched=true;
        r.shoot(shooter);for(int i=0;i<4;i++)for(var b:r.bullets)r.advance(b,.05);assertThat(target.hp).isEqualTo(100);
        r.bullets.clear();target.crouched=false;r.shoot(shooter);for(int i=0;i<4;i++)for(var b:r.bullets)r.advance(b,.05);assertThat(target.hp).isLessThan(100);
        r.bullets.clear();shooter.crouched=true;r.shoot(shooter);assertThat(r.bullets.getFirst().y-BattleTerrain.height(shooter.x,shooter.z)).isCloseTo(.8,within(1e-9));
    }
    @Test void crouchedOpponentBehindLowCoverDoesNotLeakThroughStandingSightLine(){
        var r=room();var a=player(r);var b=r.players.values().stream().skip(1).findFirst().orElseThrow();a.x=b.x=62.75;a.z=-12.8;b.z=-15.2;a.crouched=b.crouched=true;
        assertThat(BattleMatch.visible(a,b)).isFalse();var view=json.valueToTree(r.view(a.id,4000,false));assertThat(view.path("players").valueStream().filter(p->p.path("id").asText().equals(b.id.toString())).findFirst().orElseThrow().path("visible").asBoolean()).isFalse();
    }
    @Test void lowCrateVaultUsesValidatedLandingAndCannotFireOrPickupDuringTraversal(){
        var r=room();var p=player(r);p.x=59.68;p.z=-9.65;p.yaw=0;p.guns[0]=new BattleMatch.Gun("pistol");var v=BattleLocomotion.plan(p);assertThat(v).isNotNull();assertThat(v.tz).isLessThan(-12.0);
        r.action(p.id,"vault",-1,"","",4000);assertThatThrownBy(()->r.action(p.id,"pickup",1,"","",4001)).isInstanceOf(IllegalArgumentException.class);
        double start=p.z;BattleLocomotion.move(p,.05);assertThat(p.z).isEqualTo(start);assertThat(p.lift).isPositive();
        for(int i=0;i<20;i++)BattleLocomotion.move(p,.05);assertThat(p.vault).isNull();assertThat(p.lift).isZero();assertThat(BattleRules.walkable(p.x,p.z)).isTrue();assertThat(p.z).isCloseTo(v.tz,within(1e-9));
        assertThatThrownBy(()->BattleLocomotion.start(p,.5)).isInstanceOf(IllegalArgumentException.class);
    }
    @Test void vaultRejectsTallWallsAndEmptyAir(){
        var r=room();var p=player(r);assertThat(BattleLocomotion.plan(p)).isNull();p.x=-36;p.z=-42.7;p.yaw=0;assertThat(BattleLocomotion.plan(p)).isNull();
        p.x=62.75;p.z=-12.8;assertThat(BattleLocomotion.plan(p)).as("low window with an overhead header and a crate in its landing space").isNull();
    }
    @Test void airborneFighterStillReceivesRealDamage(){
        var r=room();var p=player(r);p.x=59.68;p.z=-9.65;p.yaw=0;BattleLocomotion.start(p,0);BattleLocomotion.move(p,.1);r.hurt(p,20,r.players.values().stream().skip(1).findFirst().orElseThrow());assertThat(p.hp).isEqualTo(80);
    }
    @Test void automaticAmmoUsesOwnedCategoriesAndLeavesOverflowOnTheGround(){
        var r=room();var p=player(r);p.guns[0]=new BattleMatch.Gun("pistol");p.ammo.put("pistol",78);p.autoAmmo=true;r.add("ammo",p.x+.5,p.z,"pistol",24);r.add("ammo",p.x,p.z,"rifle",24);r.add("heal",p.x,p.z,"pistol",1);r.autoAmmo(p);
        assertThat(p.ammo.get("pistol")).isEqualTo(80);assertThat(p.ammo.get("rifle")).isZero();assertThat(p.heals).isZero();assertThat(r.loot.stream().filter(i->i.category.equals("pistol")&&i.type.equals("ammo")).findFirst().orElseThrow().amount).isEqualTo(22);
        p.ammo.put("pistol",70);p.autoAmmo=false;r.autoAmmo(p);assertThat(p.ammo.get("pistol")).isEqualTo(70);
    }
    @Test void ammoCannotBeCollectedThroughALowWall(){
        var r=room();var p=player(r);p.x=62.75;p.z=-12.8;p.guns[0]=new BattleMatch.Gun("pistol");p.autoAmmo=true;r.add("ammo",62.75,-14.3,"pistol",24);r.autoAmmo(p);assertThat(p.ammo.get("pistol")).isZero();assertThatThrownBy(()->r.pickup(p,r.loot.getFirst().id)).isInstanceOf(IllegalArgumentException.class);
    }
    @Test void difficultyIsAnExplicitPracticeRoomSettingWithIdenticalWeaponStats(){
        var store=mock(BattleStore.class);var service=new BattleService(store,json);var id=UUID.randomUUID();var principal=new PlayerPrincipal(id,UUID.randomUUID(),"tester");when(store.bank(id)).thenReturn(json.readTree("{}"));
        var view=json.valueToTree(service.practice(principal,null,"easy"));var r=service.room(UUID.fromString(view.path("id").asText()));assertThat(r.difficulty).isEqualTo("easy");assertThat(r.bots.profile().path("reactionMs").asLong()).isEqualTo(1400);assertThat(view.path("difficulty").asText()).isEqualTo("easy");
        assertThatThrownBy(()->service.practice(principal,null,"cheat")).isInstanceOf(IllegalArgumentException.class);assertThat(service.rooms).containsKey(r.id);assertThat(BattleRules.stat("pistol","damage")).isEqualTo(20);verify(store,never()).startedSnapshot(any());
    }
    @Test void crouchAndSprintFootstepsShareTheSameDistanceContractForAllListeners(){
        assertThat(BattleAcoustics.hear(100,0,100,12,"step","","crouch")).isNull();assertThat(BattleAcoustics.hear(100,0,100,12,"step","","walk")).isNotNull();assertThat(BattleAcoustics.hear(100,0,100,24,"step","","sprint")).isNotNull();
    }
}
