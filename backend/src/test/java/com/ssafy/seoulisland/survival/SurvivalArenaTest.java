package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;

class SurvivalArenaTest {
    @Test void movementCrossesOldBoundaryAndStopsAtExpandedBoundary() {
        var p=new SurvivalMatch.Fighter(UUID.randomUUID(),"동료",null,null,0);p.x=12;p.z=0;
        SurvivalMatch.movePlayer(p,7,0);assertThat(p.x).isCloseTo(19,within(.01));
        SurvivalMatch.movePlayer(p,20,0);assertThat(p.x).isLessThanOrEqualTo(22-.36);
        assertThat(SurvivalMatch.walkable(22,0,.36)).isFalse();
    }
    @Test void allEightSharedCoversBlockPlayersAndBullets() {
        assertThat(SurvivalMatch.COVER.length).isEqualTo(8);
        for(double[] c:SurvivalMatch.COVER){
            assertThat(SurvivalMatch.walkable(c[0],c[1],.36)).isFalse();
            assertThat(SurvivalMatch.coverHit(c[0]-2,1,c[1],c[0]+2,1,c[1])).isBetween(0.0,1.0);
            assertThat(SurvivalMatch.walkable(c[0]+2,c[1],.36)).isTrue();
        }
    }
    @Test void mobsAndBossSpawnInsideTheExpandedMapOutsideOldArena() {
        var r=new SurvivalMatch("확장 맵",6,0,new Random(3));
        var id=UUID.randomUUID();r.join(id,"동료",null,null,0);
        r.spawn(1000);assertThat(r.mobs).hasSize(1);
        var mob=r.mobs.getFirst();assertThat(Math.hypot(mob.x,mob.z)).isCloseTo(21.5,within(.001));
        assertThat(SurvivalMatch.walkable(mob.x,mob.z,.46)).isTrue();
        SurvivalBoss.spawn(r);var boss=r.mobs.getFirst();
        assertThat(Math.hypot(boss.x,boss.z)).isEqualTo(18);
        assertThat(SurvivalMatch.walkable(boss.x,boss.z,SurvivalBoss.radius(boss))).isTrue();
    }
}

