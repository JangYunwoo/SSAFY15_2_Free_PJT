package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;

class SurvivalMatchTest {
    final UUID a=UUID.randomUUID(), b=UUID.randomUUID(), c=UUID.randomUUID(), d=UUID.randomUUID();
    SurvivalMatch playing(UUID... ids) {
        SurvivalMatch r=new SurvivalMatch("테스트",4,1_000,new Random(3));
        for(UUID id:ids){r.join(id,"동료",null,null,1_000);r.attach(id,id.toString(),1_000);r.ready(id,true);}
        r.start(ids[0],1_000);r.tick(4_000);r.spawnAt=Double.MAX_VALUE;return r;
    }
    SurvivalMatch.Mob mob(SurvivalMatch r,double hp,UUID... contributors) {
        SurvivalMatch.Mob m=new SurvivalMatch.Mob();m.id=r.nextId++;m.type="chaser";m.hp=m.maxHp=hp;m.z=-4;
        m.contributors.addAll(List.of(contributors));return m;
    }
    @Test void repeatedHitsAndDamageAmountsDoNotChangeEqualShares() {
        SurvivalMatch r=playing(a,b,c);SurvivalMatch.Mob m=mob(r,1,a,a,a,b);
        r.award(m,b,5_000);
        assertThat(r.member(a).xp).isEqualTo(6);assertThat(r.member(b).xp).isEqualTo(6);
        assertThat(r.member(c).xp).isZero();assertThat(r.member(b).kills).isEqualTo(1);assertThat(r.member(a).kills).isZero();
    }
    @Test void threeAndFourContributorsReceiveExactEqualShares() {
        SurvivalMatch r=playing(a,b,c,d);r.award(mob(r,1,a,b,c),c,5_000);
        for(UUID id:List.of(a,b,c))assertThat(r.member(id).xp).isEqualTo(4);
        assertThat(r.member(d).xp).isZero();r.award(mob(r,1,a,b,c,d),d,5_000);
        assertThat(r.member(a).xp).isEqualTo(7);assertThat(r.member(d).xp).isEqualTo(3);
    }
    @Test void realProjectileHitsRecordBothContributorsAndIgnoreSpectator() {
        SurvivalMatch r=playing(a,b,c);r.member(a).x=r.member(b).x=r.member(c).x=8;
        SurvivalMatch.Mob m=mob(r,3);r.mobs.add(m);
        for(UUID id:List.of(a,b)) {
            SurvivalMatch.Bullet shot=new SurvivalMatch.Bullet();shot.owner=id;shot.x=0;shot.z=-3;shot.y=.65;shot.vz=-24;shot.damage=id.equals(a)?2.75:.25;shot.life=2;
            r.bullets.add(shot);r.tick(id.equals(a)?4_050:4_100);
        }
        assertThat(r.mobs).isEmpty();assertThat(r.member(a).xp).isEqualTo(6);assertThat(r.member(b).xp).isEqualTo(6);assertThat(r.member(c).xp).isZero();
    }
    @Test void eachPlayerLevelsIndependentlyAndDownedPlayerCannotSelfRevive() {
        SurvivalMatch r=playing(a,b);r.member(a).xp=66;r.member(b).xp=10;r.member(a).down=true;r.member(a).hp=0;
        r.award(mob(r,1,a,b),b,5_000);
        assertThat(r.member(a).level).isEqualTo(2);assertThat(r.member(a).pending).isEqualTo(1);assertThat(r.member(a).upgradeUntil).isZero();
        assertThat(r.member(b).level).isEqualTo(1);assertThat(r.member(b).xp).isEqualTo(16);
        assertThatThrownBy(()->r.choose(a,"heal",5_001)).isInstanceOf(IllegalArgumentException.class);assertThat(r.member(a).hp).isZero();
    }
    @Test void personalUpgradeIsInvulnerableAndReconnectDoesNotExtendDeadline() {
        SurvivalMatch r=playing(a,b);r.member(a).xp=66;r.award(mob(r,1,a,b),a,5_000);
        long deadline=r.member(a).upgradeUntil;assertThat(deadline).isEqualTo(13_000);
        r.member(a).offers=List.of(new SurvivalRewards.Card("common","power","common",2),new SurvivalRewards.Card("rare","power","rare",2));
        r.hurt(r.member(a),0,0,6_000);assertThat(r.member(a).hp).isEqualTo(5);
        r.detach(a,a.toString(),6_000);r.attach(a,"new",7_000);assertThat(r.member(a).upgradeUntil).isEqualTo(deadline);
        r.tick(deadline);assertThat(r.member(a).damage).isEqualTo(1.32);assertThat(r.member(a).pending).isZero();assertThat(r.member(a).upgradeUntil).isZero();
    }
    @Test void additionalLevelsShareOriginalEightSecondWindow() {
        SurvivalMatch r=playing(a,b);r.member(a).xp=70;r.award(mob(r,1,a),a,5_000);
        r.member(a).xp=167;r.award(mob(r,1,a),a,6_000);
        r.member(a).offers=List.of(new SurvivalRewards.Card("burst-offer","burst","common",2));
        assertThat(r.member(a).pending).isEqualTo(2);r.choose(a,"burst-offer",7_000);
        assertThat(r.member(a).burst).isEqualTo(2);assertThat(r.member(a).upgradeUntil).isEqualTo(13_000);
        r.member(a).offers=List.of(new SurvivalRewards.Card("power-offer","power","common",3));
        r.tick(13_000);assertThat(r.member(a).pending).isZero();assertThat(r.member(a).damage).isEqualTo(1.22);
    }
    @Test void revivalRequiresThreeContinuousSecondsAndDamageInterruptsIt() {
        SurvivalMatch r=playing(a,b);SurvivalMatch.Fighter rescuer=r.member(a),target=r.member(b);
        rescuer.x=target.x=0;rescuer.z=0;target.z=1;target.down=true;target.hp=0;target.pending=1;
        for(int i=0;i<40;i++){long now=4_050+i*50;r.input(a,0,0,0,0,false,false,true,now);r.tick(now);}
        assertThat(rescuer.reviveProgress).isGreaterThan(1.9);r.hurt(rescuer,0,0,6_050);assertThat(rescuer.reviveProgress).isZero();
        for(int i=0;i<61;i++){long now=6_100+i*50;r.input(a,0,0,0,0,false,false,true,now);r.tick(now);}
        assertThat(target.down).isFalse();assertThat(target.hp).isEqualTo(2);assertThat(target.upgradeUntil).isGreaterThan(9_100);assertThat(target.invincibleUntil).isGreaterThan(9_100);
    }
    @Test void movingOrLeavingRangeResetsRescue() {
        SurvivalMatch r=playing(a,b);var p=r.member(a);var target=r.member(b);target.down=true;target.x=p.x;target.z=p.z+1;
        p.input.revive=true;p.input.at=5_000;r.revive(p,2,5_000);assertThat(p.reviveProgress).isEqualTo(2);
        p.input.x=1;r.revive(p,.05,5_000);assertThat(p.reviveProgress).isZero();
        p.input.x=0;r.revive(p,2,5_000);target.x=10;r.revive(p,.05,5_000);assertThat(p.reviveProgress).isZero();
    }
    @Test void allDownEndsMatchButOneDownDoesNot() {
        SurvivalMatch r=playing(a,b);r.member(a).down=true;r.tick(4_050);assertThat(r.phase).isEqualTo("playing");
        r.member(b).down=true;r.tick(4_100);assertThat(r.phase).isEqualTo("finished");
    }
    @Test void disconnectGraceKeepsVulnerableCharacterAndExpiresAfterThirtySeconds() {
        SurvivalMatch r=playing(a,b);r.detach(a,a.toString(),5_000);r.hurt(r.member(a),0,0,5_050);assertThat(r.member(a).hp).isEqualTo(4);
        r.tick(34_999);assertThat(r.member(a).left).isFalse();r.tick(35_000);assertThat(r.players.get(a).left).isTrue();
    }
    @Test void onlyHostCanStartAndLateJoinIsRejected() {
        SurvivalMatch r=new SurvivalMatch("대기",2,1_000,new Random());r.join(a,"a",null,null,1_000);r.attach(a,"a",1_000);r.ready(a,true);
        assertThatThrownBy(()->r.start(a,1_000)).isInstanceOf(IllegalArgumentException.class);
        r.join(b,"b",null,null,1_000);r.attach(b,"b",1_000);r.ready(b,true);
        assertThatThrownBy(()->r.start(b,1_000)).isInstanceOf(IllegalArgumentException.class);r.start(a,1_000);
        assertThatThrownBy(()->r.join(c,"c",null,null,1_001)).isInstanceOf(IllegalArgumentException.class);
    }
    @Test void inputsAreBoundedAndOldSocketCannotDetachReplacement() {
        SurvivalMatch r=playing(a,b);r.input(a,50,-50,0,20,false,false,false,4_050);
        assertThat(r.member(a).input.x).isEqualTo(1);assertThat(r.member(a).input.z).isEqualTo(-1);assertThat(r.member(a).input.pitch).isEqualTo(1.1);
        r.attach(a,"replacement",5_000);r.detach(a,a.toString(),5_001);assertThat(r.member(a).socket).isEqualTo("replacement");
        r.input(a,Double.NaN,0,0,0,false,false,false,5_050);assertThat(r.member(a).input.x).isEqualTo(1);
    }
}
