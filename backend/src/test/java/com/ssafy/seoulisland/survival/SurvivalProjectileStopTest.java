package com.ssafy.seoulisland.survival;
import static org.assertj.core.api.Assertions.*;
import org.junit.jupiter.api.Test;
class SurvivalProjectileStopTest {
 @Test void unupgradedProjectileStopsOnVisibleEnemyEdgeAndPiercingAllowsSecondHit(){
  for(int pierce:new int[]{0,1}){
   var setup=new SurvivalMatchTest();var r=setup.playing(setup.a,setup.b);r.elapsed=(Math.PI/2-1)/6;
   var a=setup.mob(r,20);a.id=1;a.x=0;a.z=-1.1;var b=setup.mob(r,20);b.id=2;b.x=0;b.z=-2.1;r.mobs.add(a);r.mobs.add(b);
   var shot=new SurvivalMatch.Bullet();shot.owner=setup.a;shot.y=1.24;shot.vz=-80;shot.life=2;shot.damage=2;shot.pierceLeft=pierce;r.bullets.add(shot);
   r.playerBullet(shot,.05,5000);assertThat(a.hp).isEqualTo(18);assertThat(b.hp).isEqualTo(pierce==0?20:18);assertThat(shot.life).isZero();
  }
 }
}
