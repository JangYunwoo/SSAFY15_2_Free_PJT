package com.ssafy.seoulisland.survival;
import static org.assertj.core.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;
class SurvivalGrowthTest {
 @Test void newRanksCapAndLeaveRewardPool(){
  var r=new SurvivalMatchTest();var m=r.playing(r.a,r.b);var p=m.member(r.a);
  for(String kind:List.of("crit","range","dash","sustain")){
   assertThat(SurvivalRewards.available(p)).contains(kind);
   var card=new SurvivalRewards.Card("test",kind,"legendary",2);SurvivalRewards.apply(p,card);assertThat(SurvivalRewards.growth(p,kind)).isEqualTo(3);
   SurvivalRewards.apply(p,card);assertThat(SurvivalRewards.growth(p,kind)).isEqualTo(5);assertThat(SurvivalRewards.available(p)).doesNotContain(kind);
  }
 }
 @Test void projectileAndSustainEffectsAreAuthoritative(){
  var r=new SurvivalMatch("강화",2,0,new Random(){@Override public double nextDouble(){return 0;}});var id=UUID.randomUUID();var p=r.join(id,"나",null,null,0);
  p.crit=p.range=p.sustain=5;p.input.fire=true;p.hp=1;r.shoot(p,1000);var b=r.bullets.getFirst();
  assertThat(b.damage).isEqualTo(3);assertThat(Math.abs(b.vz)).isGreaterThan(24);assertThat(b.life).isGreaterThan(1.8);
  for(int i=0;i<3;i++)r.award(new SurvivalMatch.Mob(),id,1000);assertThat(p.hp).isEqualTo(2);
  p.down=true;p.hp=0;for(int i=0;i<3;i++)r.award(new SurvivalMatch.Mob(),id,1000);assertThat(p.hp).isZero();
 }
 @Test void bossProfilesSelectDifferentPatternsAndProjectiles(){
  var setup=new SurvivalMatchTest();
  for(int round=1;round<=4;round++){
   var r=setup.playing(setup.a,setup.b);r.bossRound=round-1;SurvivalBoss.spawn(r);var b=r.mobs.getFirst();var p=r.member(setup.a);p.x=p.z=0;
   r.elapsed=b.until;SurvivalBoss.tick(r,b,p,0,5000);
   assertThat(b.phase).isEqualTo(SurvivalBoss.profile(round).path("patterns").get(0).asText());
   if(round==3){r.elapsed=b.until;SurvivalBoss.tick(r,b,p,0,6000);assertThat(r.bullets).hasSize(24);}
  }
 }
}
