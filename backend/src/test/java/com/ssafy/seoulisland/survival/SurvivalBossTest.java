package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;

class SurvivalBossTest {
    final SurvivalMatchTest setup=new SurvivalMatchTest();
    SurvivalMatch playing(){return setup.playing(setup.a,setup.b);}
    SurvivalMatch.Mob mob(SurvivalMatch r,int id,double x,double z){var m=new SurvivalMatch.Mob();m.id=id;m.type="chaser";m.x=x;m.z=z;m.hp=m.maxHp=10;r.mobs.add(m);return m;}
    SurvivalMatch.Bullet shot(){var b=new SurvivalMatch.Bullet();b.owner=setup.a;b.y=.65;b.vz=-24;b.damage=2;b.life=2;return b;}
    @Test void bossAppearsAtTwoMinutesAndScalesForStartingPlayers(){
        var r=playing();r.elapsed=SurvivalBoss.rule("interval")-.01;r.tick(4_050);assertThat(r.mobs).hasSize(1);var boss=r.mobs.getFirst();assertThat(boss.type).isEqualTo("boss");assertThat(boss.round).isEqualTo(1);
        assertThat(boss.maxHp).isEqualTo(320*1.65);r.tick(4_100);assertThat(r.bossRound).isEqualTo(1);
    }
    @Test void bossTelegraphsBeforeAttackAndRotatesPatterns(){
        var r=playing();SurvivalBoss.spawn(r);var m=r.mobs.getFirst();var p=r.member(setup.a);p.x=2;p.z=2;
        r.elapsed=m.until;SurvivalBoss.tick(r,m,p,0,5_000);assertThat(m.phase).isEqualTo("chargeWarn");double dx=m.dx;
        p.x=-3;r.elapsed=m.until;SurvivalBoss.tick(r,m,p,.05,5_050);assertThat(m.phase).isEqualTo("charge");assertThat(m.dx).isEqualTo(dx);
        r.elapsed=m.until;SurvivalBoss.tick(r,m,p,0,6_000);assertThat(m.phase).isEqualTo("recover");
        r.elapsed=m.until;SurvivalBoss.tick(r,m,p,0,7_000);r.elapsed=m.until;SurvivalBoss.tick(r,m,p,0,7_100);assertThat(m.phase).isEqualTo("novaWarn");
        r.elapsed=m.until;SurvivalBoss.tick(r,m,p,0,8_000);assertThat(r.bullets).hasSize(16);assertThat(m.phase).isEqualTo("recover");
        r.elapsed=m.until;SurvivalBoss.tick(r,m,p,0,9_000);r.elapsed=m.until;SurvivalBoss.tick(r,m,p,0,9_100);assertThat(m.phase).isEqualTo("quakeWarn");
        double aim=m.aimX;p.x=10;r.elapsed=m.until;SurvivalBoss.tick(r,m,p,0,10_000);assertThat(m.aimX).isEqualTo(aim);assertThat(p.hp).isEqualTo(5);
    }
    @Test void bossVictoryRewardsEveryoneOnceAndDownedPlayerWaitsForRevival(){
        var r=playing();SurvivalBoss.spawn(r);var m=r.mobs.getFirst();var a=r.member(setup.a);var b=r.member(setup.b);a.xp=66;b.down=true;b.hp=0;
        r.damageMob(m,100000,a.id,5_000);assertThat(r.bossKills).isEqualTo(1);assertThat(a.pending).isEqualTo(2);assertThat(b.pending).isEqualTo(1);assertThat(b.offers).isEmpty();
        assertThat(a.offers).extracting(SurvivalRewards.Card::kind).containsExactly("pierce","ricochet","blast");assertThat(a.offers).allMatch(c->c.source().equals("boss"));
        var old=a.offers;long until=a.upgradeUntil;r.detach(a.id,a.id.toString(),5_100);r.attach(a.id,"new",5_200);assertThat(a.offers).isSameAs(old);assertThat(a.upgradeUntil).isEqualTo(until);
        r.choose(a.id,a.offers.getFirst().id(),5_300);assertThat(a.pierce).isEqualTo(1);assertThat(a.offers).allMatch(c->c.source().equals("level"));assertThat(a.upgradeUntil).isEqualTo(until);
        b.down=false;b.hp=2;r.openUpgrade(b,6_000);assertThat(b.offers).allMatch(c->c.source().equals("boss"));
        r.damageMob(m,100000,a.id,6_000);assertThat(r.bossKills).isEqualTo(1);assertThat(r.nextBossAt).isEqualTo(r.elapsed+SurvivalBoss.rule("interval"));
    }
    @Test void armorAndRecoveryHaveDistinctDamageMultipliers(){
        var r=playing();SurvivalBoss.spawn(r);var m=r.mobs.getFirst();r.damageMob(m,10,setup.a,5_000);assertThat(m.maxHp-m.hp).isEqualTo(5.5);
        m.phase="recover";r.damageMob(m,10,setup.a,5_100);assertThat(m.maxHp-m.hp).isEqualTo(23);
    }
    @Test void quakeDamagesInsideTheTelegraphAndRespectsUpgradeImmunity(){
        var r=playing();SurvivalBoss.spawn(r);var m=r.mobs.getFirst();var a=r.member(setup.a);var b=r.member(setup.b);a.x=a.z=0;b.x=8;b.z=0;
        m.phase="quakeWarn";m.aimX=m.aimZ=0;m.until=r.elapsed;SurvivalBoss.tick(r,m,a,0,5_000);assertThat(a.hp).isEqualTo(4);assertThat(b.hp).isEqualTo(5);
        a.invincibleUntil=0;a.upgradeUntil=8_000;m.phase="quakeWarn";m.until=r.elapsed;SurvivalBoss.tick(r,m,b,0,6_000);assertThat(a.hp).isEqualTo(4);
    }
    @Test void piercingAndRicochetHitDistinctTargetsAndCannotCrossCover(){
        var r=playing();var first=mob(r,1,0,-1);var next=mob(r,2,0,-2);var b=shot();b.pierceLeft=1;r.playerBullet(b,.2,5_000);assertThat(first.hp).isEqualTo(8);assertThat(next.hp).isEqualTo(8);
        r.mobs.clear();first=mob(r,3,0,-1);next=mob(r,4,1.6,-1);b=shot();b.bouncesLeft=1;b.ricochet=1;r.playerBullet(b,.2,5_000);assertThat(first.hp).isEqualTo(8);assertThat(next.hp).isCloseTo(8.6,within(1e-9));
        r.mobs.clear();double[] cover=SurvivalMatch.COVER[0];first=mob(r,5,cover[0],cover[1]-2);next=mob(r,6,cover[0],cover[1]+2);b=shot();b.x=cover[0];b.z=cover[1]-3;b.vz=24;b.pierceLeft=4;r.playerBullet(b,.3,5_000);assertThat(first.hp).isEqualTo(8);assertThat(next.hp).isEqualTo(10);assertThat(b.life).isZero();
    }
    @Test void explosionIsNonRecursiveAndCreditsTheShooter(){
        var r=playing();var first=mob(r,1,0,-1);var side=mob(r,2,1,-1);var far=mob(r,3,6,-1);var b=shot();b.blast=1;r.playerBullet(b,.2,5_000);
        assertThat(first.hp).isEqualTo(8);assertThat(side.hp).isEqualTo(9);assertThat(far.hp).isEqualTo(10);assertThat(side.contributors).containsExactly(setup.a);
        assertThat(r.member(setup.a).events).anyMatch(e->e.get("type").equals("blast"));
    }
    @Test void bossUnlocksSpecialGrowthInNormalRewardsAfterBaseStatsAreCapped(){
        var r=playing();var p=r.member(setup.a);p.crit=p.range=p.dash=p.sustain=5;p.burst=p.pellets=5;p.rate=2.5;p.speed=1.7;p.maxHp=10;p.hp=9;
        assertThat(SurvivalRewards.available(p)).containsExactly("power","heal");SurvivalRewards.apply(p,SurvivalRewards.boss(p).getFirst());
        assertThat(SurvivalRewards.available(p)).containsExactly("power","heal","pierce");SurvivalRewards.apply(p,new SurvivalRewards.Card("rare","pierce","rare",10));assertThat(p.pierce).isEqualTo(3);
    }
}
