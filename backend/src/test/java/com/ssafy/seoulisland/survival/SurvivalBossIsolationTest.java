package com.ssafy.seoulisland.survival;
import static org.assertj.core.api.Assertions.*;import org.junit.jupiter.api.Test;
class SurvivalBossIsolationTest {
 @Test void wavesStopDuringBossAndResumeAfterVictory(){
  var setup=new SurvivalMatchTest();var r=setup.playing(setup.a,setup.b);r.mobs.add(setup.mob(r,20));r.mobs.add(setup.mob(r,20));var oldShot=new SurvivalMatch.Bullet();oldShot.enemy=true;oldShot.life=3;r.bullets.add(oldShot);SurvivalBoss.spawn(r);assertThat(r.mobs).hasSize(1);assertThat(r.bullets).isEmpty();assertThat(r.member(setup.a).kills).isZero();var boss=r.mobs.getFirst();boss.phase="recover";boss.until=Double.MAX_VALUE;r.spawnAt=0;
  for(int i=1;i<=300;i++)r.tick(4000+i*50);assertThat(r.mobs).containsExactly(boss);
  r.damageMob(boss,100000,setup.a,19000);r.tick(19050);assertThat(r.mobs).anyMatch(m->!m.type.equals("boss"));
 }
 @Test void bossChargeIgnoresCoverButKeepsArenaBoundaryAndCanEscapeCover(){
  var setup=new SurvivalMatchTest();var r=setup.playing(setup.a,setup.b);SurvivalBoss.spawn(r);var b=r.mobs.getFirst();double[] c=SurvivalMatch.COVER[0];
  b.x=c[0]-3;b.z=c[1];b.phase="charge";b.dx=1;b.dz=0;b.until=Double.MAX_VALUE;
  for(int i=0;i<10;i++)SurvivalBoss.tick(r,b,r.member(setup.a),.05,5000);assertThat(b.x).isGreaterThan(c[0]+2);
  b.x=c[0]-3;b.z=c[1];for(int i=0;i<60;i++)r.moveMob(b,.12,0);assertThat(b.x).isLessThan(c[0]);
  b.x=c[0];b.z=c[1];r.moveMob(b,.12,0);assertThat(b.x).isGreaterThan(c[0]);
  b.x=SurvivalArena.HALF-SurvivalBoss.radius(b)-.01;b.z=0;
  for(int i=0;i<100;i++)SurvivalBoss.tick(r,b,r.member(setup.a),.05,5000);
  assertThat(b.x).isLessThanOrEqualTo(SurvivalArena.HALF-SurvivalBoss.radius(b));
 }
}
