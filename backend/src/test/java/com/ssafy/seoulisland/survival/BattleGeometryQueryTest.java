package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

class BattleGeometryQueryTest {
    static double legacyHit(BattleObstacles.Solid solid,double[] a,double[] b,double padding){
        double broad=BattleRules.hit(a,b,new double[]{solid.x-solid.w-padding,solid.y-padding,solid.z-solid.d-padding},new double[]{solid.x+solid.w+padding,solid.y+solid.h+padding,solid.z+solid.d+padding});
        return Double.isFinite(broad)&&solid.planes.length>0?BattleObstacles.clip(a,b,solid.planes,padding):broad;
    }
    static double exhaustive(double[] a,double[] b){
        double first=Double.POSITIVE_INFINITY;
        for(var solid:BattleObstacles.ALL)first=Math.min(first,legacyHit(solid,a,b,0));
        return first;
    }
    static void sameQuery(double[] a,double[] b){
        double obstacle=exhaustive(a,b),world=Math.min(obstacle,BattleTerrain.groundHit(a,b));
        assertThat(BattleObstacles.firstHit(a,b)).isEqualTo(obstacle);
        assertThat(BattleRules.worldHit(a,b)).isEqualTo(world);
        for(double limit:new double[]{.999,1-1e-9,1}){
            assertThat(BattleObstacles.clearSight(a,b,limit)).isEqualTo(obstacle>limit);
            assertThat(BattleRules.clearSight(a,b,limit)).isEqualTo(world>limit);
        }
        if(Double.isFinite(obstacle))for(double limit:new double[]{Math.nextDown(obstacle),obstacle,Math.nextUp(obstacle)})
            assertThat(BattleObstacles.clearSight(a,b,limit)).isEqualTo(obstacle>limit);
    }
    @Test void scalarSlabsPreserveEndpointInsideTangentAndParallelRules(){
        var solid=new BattleObstacles.Solid(new JsonMapper().readTree("{\"x\":0,\"z\":0,\"baseY\":0,\"width\":2,\"depth\":2,\"height\":2}"));
        assertThat(solid.hit(new double[]{-2,1,0},new double[]{-1,1,0},0)).isEqualTo(1);
        assertThat(solid.hit(new double[]{0,1,0},new double[]{0,1,0},0)).isZero();
        assertThat(solid.hit(new double[]{2,1,0},new double[]{2,1,0},0)).isInfinite();
        assertThat(solid.hit(new double[]{-2,2,1},new double[]{2,2,1},0)).isEqualTo(.25);
        assertThat(solid.hit(new double[]{-2,Math.nextUp(2.0),1},new double[]{2,Math.nextUp(2.0),1},0)).isInfinite();
        for(double delta:new double[]{0,Math.nextDown(1e-9),1e-9,Math.nextUp(1e-9),-1e-9}){
            double[] a={-1-5e-10,1,0},b={a[0]+delta,1,0};
            assertThat(solid.hit(a,b,0)).isEqualTo(legacyHit(solid,a,b,0));
        }
        var endpoint=new BattleObstacles.Solid(new JsonMapper().readTree("{\"x\":1,\"z\":0,\"baseY\":0,\"width\":2,\"depth\":2,\"height\":2}"));
        for(double limit:new double[]{.999,1-1e-9,1}){
            double[] a={-limit,1,0},b={1-limit,1,0};
            assertThat(endpoint.hit(a,b,0)).isEqualTo(limit);
        }
    }
    @Test void authoredConvexSlabsAndPrecompiledFootprintsMatchOriginalRules(){
        var random=new Random(981);
        for(var solid:BattleObstacles.ALL){
            for(int i=0;i<5;i++){
                double[] a={solid.x+random.nextDouble(-2,2)*solid.w,solid.y+random.nextDouble(-1,2)*solid.h,solid.z+random.nextDouble(-2,2)*solid.d};
                double[] b={solid.x+random.nextDouble(-2,2)*solid.w,solid.y+random.nextDouble(-1,2)*solid.h,solid.z+random.nextDouble(-2,2)*solid.d};
                for(double padding:new double[]{0,.4})assertThat(solid.hit(a,b,padding)).isEqualTo(legacyHit(solid,a,b,padding));
                double expected;
                if(solid.foot.length==0)expected=BattleRules.hit(new double[]{a[0],.5,a[2]},new double[]{b[0],.5,b[2]},new double[]{solid.x-solid.w-.4,0,solid.z-solid.d-.4},new double[]{solid.x+solid.w+.4,1,solid.z+solid.d+.4});
                else{
                    double[][] planes=new double[solid.foot.length][];
                    for(int j=0;j<planes.length;j++)planes[j]=new double[]{solid.foot[j][0],0,solid.foot[j][1],solid.foot[j][2]};
                    expected=BattleObstacles.clip(new double[]{a[0],0,a[2]},new double[]{b[0],0,b[2]},planes,.4);
                }
                assertThat(solid.walkHit(a[0],a[2],b[0],b[2])).isEqualTo(expected);
            }
        }
    }
    @Test void compiledCellsPreserveMultiCellNearestHitsAndMapOutsideRays(){
        sameQuery(new double[]{-1000,1000,-1000},new double[]{-900,1000,-900});
        sameQuery(new double[]{-1000,1,18},new double[]{1000,1,18});
        sameQuery(new double[]{-1000,1000,18},new double[]{1000,-1000,18});
        sameQuery(new double[]{-120,5,-120},new double[]{120,5,120});
        for(var solid:BattleObstacles.ALL){
            double[] a={solid.minX-1,solid.y+solid.h/2,solid.z},b={solid.maxX+1,solid.y+solid.h/2,solid.z};
            sameQuery(a,b);
            sameQuery(new double[]{solid.x,solid.y,solid.z},new double[]{solid.x,solid.y,solid.z});
            sameQuery(new double[]{solid.minX,solid.maxY,solid.minZ},new double[]{solid.maxX,solid.maxY,solid.minZ});
        }
    }
    @Test void terrainOnlyCrossingsAndGroundContactKeepStrictVisibilityThresholds(){
        double x=1000,z=1000,floor=BattleTerrain.height(x,z);
        double[] a={x,floor+1,z},b={x,floor-1,z},ground={x,floor,z};
        assertThat(BattleObstacles.firstHit(a,b)).isInfinite();
        double hit=BattleRules.worldHit(a,b);
        assertThat(hit).isCloseTo(.5,within(1e-12));
        for(double limit:new double[]{.999,1-1e-9,1,Math.nextDown(hit),hit,Math.nextUp(hit)})
            assertThat(BattleRules.clearSight(a,b,limit)).isEqualTo(hit>limit);
        assertThat(BattleRules.clearSight(a,a,1)).isTrue();
        assertThat(BattleRules.clearSight(ground,ground,1)).isFalse();
        sameQuery(b,a);
    }
    @Test void epochRolloverCannotHidePreviouslyVisitedSolids(){
        try{
            var work=BattleObstacles.RAY_WORK.get();
            Arrays.fill(work.seenEpoch,1);work.epoch=Integer.MAX_VALUE;
            sameQuery(new double[]{-111,1,18},new double[]{111,1,18});
            Arrays.fill(work.seenEpoch,Integer.MAX_VALUE-1);work.epoch=Integer.MAX_VALUE-1;
            sameQuery(new double[]{-111,2,0},new double[]{111,2,0});
            sameQuery(new double[]{-111,1,18},new double[]{111,1,18});
        }finally{BattleObstacles.RAY_WORK.remove();}
    }
    @Test void concurrentThreadsCannotSuppressEachOthersIntersections()throws Exception{
        try(var workers=Executors.newFixedThreadPool(3)){
            var barrier=new CyclicBarrier(3);var tasks=new ArrayList<Callable<Void>>();
            for(int thread=0;thread<3;thread++){
                int seed=thread;
                tasks.add(()->{
                    barrier.await(5,TimeUnit.SECONDS);var random=new Random(seed);
                    for(int i=0;i<200;i++)sameQuery(new double[]{random.nextDouble(-150,150),random.nextDouble(-1,15),random.nextDouble(-150,150)},new double[]{random.nextDouble(-150,150),random.nextDouble(-1,15),random.nextDouble(-150,150)});
                    return null;
                });
            }
            for(var result:workers.invokeAll(tasks))result.get(30,TimeUnit.SECONDS);
        }
    }
    @Test void ownEffectsStillRespectAgeAndDistanceFilters(){
        var room=new BattleMatch(1000,new Random(7));
        var viewer=new BattleMatch.Fighter(UUID.randomUUID(),"viewer",null,null,1000);room.players.put(viewer.id,viewer);room.host=viewer.id;room.elapsed=10;
        room.visual("impact","actor",viewer.id,"x",0.0,"y",-10.0,"z",0.0);
        room.visual("impact","target",viewer.id,"x",90.0,"y",-10.0,"z",0.0);
        room.visual("impact","actor",viewer.id,"x",Math.nextUp(90.0),"y",-10.0,"z",0.0);
        room.visual("impact","actor",viewer.id,"x",0.0,"y",-10.0,"z",0.0);room.worldEvents.getLast().put("at",8.99);
        var boundary=room.worldEvents.getFirst();boundary.put("at",9.0);
        var view=new JsonMapper().valueToTree(room.view(viewer.id,1000,false));
        assertThat(view.path("effects").valueStream().map(e->e.path("id").asInt()).toList()).containsExactly(1,2);
    }
}
