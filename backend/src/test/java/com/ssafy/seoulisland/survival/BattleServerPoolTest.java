package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.Test;
import org.springframework.boot.env.YamlPropertySourceLoader;
import org.springframework.core.io.ClassPathResource;
import org.springframework.mock.env.MockEnvironment;

class BattleServerPoolTest {
    @Test void connectionPoolKeepsExistingCeilingAndTimeoutWhileAllowingIdleOverride()throws Exception{
        var environment=new MockEnvironment();
        for(var source:new YamlPropertySourceLoader().load("application",new ClassPathResource("application.yml")))environment.getPropertySources().addLast(source);
        String root="spring.datasource.hikari.";
        assertThat(environment.getProperty(root+"maximum-pool-size",Integer.class)).isEqualTo(20);
        assertThat(environment.getProperty(root+"minimum-idle",Integer.class)).isEqualTo(20);
        assertThat(environment.getProperty(root+"connection-timeout",Long.class)).isEqualTo(30000L);
        environment.setProperty("DB_POOL_MAX","8");
        assertThat(environment.getProperty(root+"minimum-idle",Integer.class)).isEqualTo(8);
        environment.setProperty("DB_POOL_MIN_IDLE","3");
        assertThat(environment.getProperty(root+"minimum-idle",Integer.class)).isEqualTo(3);
    }
    // Frozen pre-optimization implementation: tests triangle/grid boundaries against the old rules.
    static double legacyHit(double[] a,double[] b){
        double dx=b[0]-a[0],dz=b[2]-a[2];ArrayList<Double> ts=new ArrayList<>();ts.add(0.0);ts.add(1.0);
        for(int axis:new int[]{0,2}){double start=a[axis],delta=b[axis]-start,origin=axis==0?BattleTerrain.OX:BattleTerrain.OZ;if(Math.abs(delta)<1e-10)continue;
            double lo=Math.min(start,start+delta),hi=Math.max(start,start+delta);
            for(int k=(int)Math.floor((lo-origin)/BattleTerrain.STEP)+1;k<=(hi-origin)/BattleTerrain.STEP;k++){double t=(origin+k*BattleTerrain.STEP-start)/delta;if(t>0&&t<1)ts.add(t);}}
        ts.sort(Double::compare);
        for(int i=1;i<ts.size();i++){
            double lo=ts.get(i-1),hi=ts.get(i),mid=(lo+hi)/2,x=a[0]+dx*mid,z=a[2]+dz*mid;
            double cx=BattleTerrain.OX+Math.floor((x-BattleTerrain.OX)/BattleTerrain.STEP)*BattleTerrain.STEP,cz=BattleTerrain.OZ+Math.floor((z-BattleTerrain.OZ)/BattleTerrain.STEP)*BattleTerrain.STEP;
            double diagonal=Math.abs(dz-dx)>1e-10?(a[0]-cx-a[2]+cz)/(dz-dx):Double.POSITIVE_INFINITY;
            double[] parts=diagonal>lo&&diagonal<hi?new double[]{lo,diagonal,hi}:new double[]{lo,hi};
            for(int j=1;j<parts.length;j++){double t0=parts[j-1],t1=parts[j],c0=BattleTerrain.clearance(a,b,t0),c1=BattleTerrain.clearance(a,b,t1);if(c0<=0)return t0;if(c1<=0)return t0+(t1-t0)*c0/(c0-c1);}
        }return Double.POSITIVE_INFINITY;
    }
    static void sameHit(double[] a,double[] b){
        double expected=legacyHit(a,b),actual=BattleTerrain.groundHit(a,b);
        if(Double.isInfinite(expected))assertThat(actual).isEqualTo(expected);else assertThat(actual).isCloseTo(expected,within(1e-12));
    }
    @Test void reusedTerrainScratchPreservesSeededAndBoundaryCollisions(){
        var random=new Random(715);double x=BattleTerrain.OX+10*BattleTerrain.STEP,z=BattleTerrain.OZ+10*BattleTerrain.STEP;
        sameHit(new double[]{x,100,z},new double[]{x,-100,z});
        sameHit(new double[]{x,100,z},new double[]{x,100,z});
        sameHit(new double[]{x,-100,z},new double[]{x,-100,z});
        sameHit(new double[]{x,2,z},new double[]{x+50,-2,z+50});
        sameHit(new double[]{x,2,z},new double[]{x+50,-2,z});
        for(int i=0;i<2000;i++){
            double[] a={random.nextDouble(-220,220),random.nextDouble(-4,18),random.nextDouble(-220,220)};
            double[] b={random.nextDouble(-220,220),random.nextDouble(-4,18),random.nextDouble(-220,220)};
            sameHit(a,b);sameHit(b,a);
        }
    }
    @Test void terrainWorkersHaveIndependentScratchAndDoNotRetainOutlierCapacity()throws Exception{
        BattleTerrain.RAY_WORK.remove();var mine=BattleTerrain.RAY_WORK.get();var cuts=mine.cuts;
        sameHit(new double[]{0,100,0},new double[]{1,100,1});assertThat(mine.cuts).isSameAs(cuts);
        try(var workers=Executors.newFixedThreadPool(2)){
            var barrier=new CyclicBarrier(2);
            Callable<BattleTerrain.RayWork> task=()->{var own=BattleTerrain.RAY_WORK.get();barrier.await(5,TimeUnit.SECONDS);for(int i=0;i<100;i++)sameHit(new double[]{-100,3,i},new double[]{100,-1,-i});return own;};
            var a=workers.submit(task);var b=workers.submit(task);
            assertThat(a.get(10,TimeUnit.SECONDS)).isNotSameAs(b.get(10,TimeUnit.SECONDS)).isNotSameAs(mine);
        }
        double extent=BattleTerrain.STEP*6000;
        sameHit(new double[]{-extent,100,0},new double[]{extent,100,0});
        assertThat(mine.cuts.length).isLessThanOrEqualTo(BattleTerrain.MAX_RETAINED_CUTS);
        sameHit(new double[]{0,10,0},new double[]{1,-1,0});
    }
    @Test void recycledShotsResetFalloffAndReferencesWithoutChangingPreviousSnapshot(){
        var room=new BattleMatch(1000,new Random(9));var id=UUID.randomUUID();
        var fighter=new BattleMatch.Fighter(id,"pool",null,null,1000);fighter.guns[0]=new BattleMatch.Gun("rifle");fighter.x=12;fighter.z=15;room.players.put(id,fighter);
        room.shoot(fighter);var first=room.bullets.getFirst();var snapshot=(Map<?,?>)first.view();var expected=new LinkedHashMap<>(snapshot);int oldId=first.id;
        first.travel=99;first.life=0;first.rayStart[0]=99;first.rayEnd[0]=99;
        room.reclaimBullets();assertThat(first.owner).isNull();assertThat(first.category).isNull();
        assertThat(first.travel).isZero();assertThat(first.rayStart).containsOnly(0);assertThat(first.rayEnd).containsOnly(0);
        fighter.x=40;room.shoot(fighter);var second=room.bullets.getFirst();
        assertThat(second).isSameAs(first);assertThat(second.id).isGreaterThan(oldId);assertThat(second.travel).isZero();
        assertThat(snapshot).isEqualTo(expected);assertThat(snapshot.get("x")).isEqualTo(12.0);assertThat(snapshot.get("id")).isEqualTo(oldId);
    }
    @Test void recyclingPreservesSurvivorOrderAndBoundsRetainedObjectsPerRoom(){
        var room=new BattleMatch(1,new Random(1));var other=new BattleMatch(1,new Random(1));
        var acquired=new ArrayList<BattleMatch.Bullet>();
        for(int i=0;i<700;i++){var b=room.acquireBullet();b.id=i;b.life=i%2;room.bullets.add(b);acquired.add(b);}
        room.reclaimBullets();assertThat(room.bullets).extracting(b->b.id).containsExactlyElementsOf(java.util.stream.IntStream.range(0,700).filter(i->i%2==1).boxed().toList());
        room.clearBullets();assertThat(room.bullets).isEmpty();assertThat(room.freeBullets).hasSize(BattleMatch.MAX_BULLETS);
        assertThat(new HashSet<>(room.freeBullets)).hasSize(BattleMatch.MAX_BULLETS);
        assertThat(other.freeBullets).doesNotContainAnyElementsOf(acquired);
    }
    @Test void sustainedShotgunFireStillHonorsExistingActiveBulletCap(){
        var room=new BattleMatch(1,new Random(1));var p=new BattleMatch.Fighter(UUID.randomUUID(),"pool",null,null,1);p.guns[0]=new BattleMatch.Gun("shotgun");room.players.put(p.id,p);
        for(int i=0;i<100;i++){p.gun().magazine=8;room.shoot(p);}
        assertThat(room.bullets).hasSize(512);assertThat(room.bullets.stream().map(b->b.id).distinct().count()).isEqualTo(512);
        room.clearBullets();assertThat(room.freeBullets).hasSize(512);
    }
}
