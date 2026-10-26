package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

class BattleEnvironmentTest {
    static final JsonNode ENV=BattleRules.DATA.path("map").path("environment");
    double[] point(JsonNode p,double x,double z){double yaw=p.path("rotationY").asDouble();return new double[]{p.path("x").asDouble()+x*Math.cos(yaw)+z*Math.sin(yaw),p.path("z").asDouble()-x*Math.sin(yaw)+z*Math.cos(yaw)};}
    double[] eye(double[] p,double height){return new double[]{p[0],BattleTerrain.height(p[0],p[1])+height,p[1]};}
    @Test void everyBuildingHasTraversableFrontBackDoorsAndReachableInterior(){
        for(var p:ENV.path("pois")){
            double d=p.path("localDepth").asDouble();double[] front=point(p,0,d/2+2),back=point(p,0,-d/2-2),inside=point(p,0,0);
            assertThat(BattleNavigation.clear(front[0],front[1],back[0],back[1])).as(p.path("id").asText()).isTrue();
            assertThat(BattleNavigation.path(front[0],front[1],inside[0],inside[1])).isNotEmpty();
            assertThat(BattleObstacles.firstHit(eye(front,1.25),eye(back,1.25))).isInfinite();
            double[] outside=point(p,3,d/2+2),behind=point(p,3,d/2-2);
            assertThat(BattleNavigation.clear(outside[0],outside[1],behind[0],behind[1])).isFalse();
            assertThat(BattleObstacles.firstHit(eye(outside,1.25),eye(behind,1.25))).isFinite();
        }
    }
    @Test void windowsPassEyeRaysButSillsPreventWalkingAndRoofBlocksBullets(){
        for(var p:ENV.path("pois")){
            double w=p.path("localWidth").asDouble(),d=p.path("localDepth").asDouble();double[] a=point(p,w/2+1,d/4),b=point(p,w/2-1,d/4);
            assertThat(BattleObstacles.firstHit(eye(a,1.5),eye(b,1.5))).as(p.path("id").asText()).isInfinite();
            assertThat(BattleNavigation.clear(a[0],a[1],b[0],b[1])).isFalse();
            var c=point(p,0,0);assertThat(BattleObstacles.firstHit(eye(c,2),eye(c,9))).isFinite();
        }
    }
    @Test void everySupportedRosterStartsUnblockedWithReachableFirstGun(){
        for(int n=4;n<=8;n++)for(int i=0;i<n;i++){
            double a=i*Math.PI*2/n,r=n==4?60:80,x=Math.cos(a)*r,z=Math.sin(a)*r,gx=x-Math.sin(a)*5,gz=z+Math.cos(a)*5;
            assertThat(BattleRules.walkable(x,z)).as("spawn n=%s i=%s",n,i).isTrue();assertThat(BattleRules.walkable(gx,gz)).isTrue();assertThat(BattleNavigation.path(x,z,gx,gz)).isNotEmpty();
        }
    }
    @Test void actualMatchPlacesLootInEveryEnterableBuildingAndCourts(){
        var r=new BattleMatch(1000,new Random(11));for(int i=0;i<8;i++){UUID id=UUID.randomUUID();r.join(id,"test"+i,new JsonMapper().readTree("{}"),null,1000);r.attach(id,"s"+i,1000);}r.start(1000);
        assertThat(r.loot).hasSize(56);assertThat(r.loot).allMatch(i->BattleRules.walkable(i.x,i.z));
        for(var poi:ENV.path("pois")){long count=r.loot.stream().filter(i->Math.abs(i.x-poi.path("x").asDouble())<poi.path("width").asDouble()/2&&Math.abs(i.z-poi.path("z").asDouble())<poi.path("depth").asDouble()/2).count();assertThat(count).as(poi.path("id").asText()).isGreaterThanOrEqualTo(3);}
    }
    @Test void districtsAndRoutesHaveReachableCheckpointsAndFlanksAvoidUnbrokenSightlines(){
        for(var d:ENV.path("districts")){double x=d.path("reviewXZ").get(0).asDouble(),z=d.path("reviewXZ").get(1).asDouble();assertThat(BattleRules.walkable(x,z)).as(d.path("id").asText()).isTrue();}
        for(var route:ENV.path("routes")){
            var points=route.path("points");
            for(int i=0;i<points.size()-1;i++){
                double x=points.get(i).get(0).asDouble(),z=points.get(i).get(1).asDouble(),tx=points.get(i+1).get(0).asDouble(),tz=points.get(i+1).get(1).asDouble();
                assertThat(BattleRules.walkable(x,z)).as(route.path("id").asText()+" start "+i).isTrue();assertThat(BattleRules.walkable(tx,tz)).as(route.path("id").asText()+" end "+i).isTrue();
                var path=BattleNavigation.path(x,z,tx,tz);assertThat(path).as(route.path("id").asText()+" segment "+i).isNotEmpty();
                for(var p:path){assertThat(BattleNavigation.clear(x,z,p[0],p[1])).isTrue();x=p[0];z=p[1];}
            }
        }
    }
    @Test void convexRocksHaveTangentMissesInsideTheirBroadBounds(){
        var rock=BattleRules.DATA.path("map").path("blockers").valueStream().filter(c->c.path("kind").asText().equals("rock")).findFirst().orElseThrow();
        var solid=new BattleObstacles.Solid(rock);double x=solid.x+solid.w*.98,z=solid.z+solid.d*.98;
        assertThat(solid.hit(new double[]{x,solid.y-1,z},new double[]{x,solid.y+solid.h+1,z},0)).isInfinite();
        assertThat(solid.hit(new double[]{solid.x,solid.y-1,solid.z},new double[]{solid.x,solid.y+solid.h+1,solid.z},0)).isFinite();
    }
}
