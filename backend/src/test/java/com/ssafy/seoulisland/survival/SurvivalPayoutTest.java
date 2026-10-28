package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.Test;

class SurvivalPayoutTest {
    SurvivalMatch solo(){
        var r=new SurvivalMatch("single",1,1000,new Random(1),true);var id=UUID.randomUUID();
        r.join(id,"me",null,null,1000);r.attach(id,"socket",1000);r.ready(id,true);r.start(id,1000);r.tick(4000);r.spawnAt=Double.MAX_VALUE;return r;
    }
    @Test void soloIsPrivateStartsAloneAndUsesSmallArena(){
        var r=solo();var p=r.players.values().iterator().next();assertThat(r.phase).isEqualTo("playing");assertThat(p.x).isZero();
        assertThat(r.half()).isEqualTo(13);assertThat(r.bossSpawnRadius()).isEqualTo(10);
        SurvivalMatch.movePlayer(p,30,0,r.half(),r.covers());assertThat(p.x).isLessThanOrEqualTo(12.64);
        assertThat(r.roomCoverHit(-6,1,3,-2,1,3)).isBetween(0.,1.);
        assertThatThrownBy(()->r.join(UUID.randomUUID(),"other",null,null,4100)).isInstanceOf(IllegalArgumentException.class);
    }
    @Test void soloUpgradePausesScoringAndNeverAutomaticallyChooses(){
        var r=solo();var p=r.players.values().iterator().next();p.pending=1;p.rewardLevels.add(2);r.openUpgrade(p,4000);
        double elapsed=r.elapsed;r.tick(400000);assertThat(r.elapsed).isEqualTo(elapsed);assertThat(p.pending).isEqualTo(1);
        r.choose(p.id,p.offers.getFirst().id(),400001);r.tick(400050);assertThat(p.pending).isZero();assertThat(r.elapsed).isGreaterThan(elapsed);
    }
    @Test void onlyRecentContributorsWithFreshActiveInputAccumulateTime(){
        var r=solo();var p=r.players.values().iterator().next();
        r.input(p.id,1,0,0,0,false,false,false,4050);r.tick(4050);assertThat(p.activeSeconds).isZero();
        p.contributionAt=4050;r.input(p.id,1,0,0,0,false,false,false,4100);r.tick(4100);assertThat(p.activeSeconds).isCloseTo(.05,within(.0001));
        double active=p.activeSeconds;r.tick(5000);assertThat(p.activeSeconds).isEqualTo(active);
        r.input(p.id,0,0,0,0,false,false,false,5050);r.tick(5050);assertThat(p.activeSeconds).isEqualTo(active);
        p.activeSeconds=30;p.damageDealt=1;p.down=true;assertThat(SurvivalResults.eligible(p)).isTrue();
        p.left=true;assertThat(SurvivalResults.eligible(p)).isFalse();
    }
    @Test void bossBonusRequiresDamageOrRevivalDuringThatBossAndSurvivesBeingDowned(){
        var r=new SurvivalMatchTest().playing(UUID.randomUUID(),UUID.randomUUID(),UUID.randomUUID());
        var team=new ArrayList<>(r.players.values());var boss=new SurvivalMatch.Mob();boss.type="boss";boss.id=99;boss.round=1;boss.hp=100;boss.phase="recover";r.mobs.add(boss);r.bossRound=1;
        r.damageMob(boss,1,team.get(0).id,5000);team.get(0).down=true;
        var rescuer=team.get(1);rescuer.x=team.get(0).x;rescuer.z=team.get(0).z;rescuer.input.revive=true;rescuer.input.at=5000;rescuer.reviveProgress=2.99;rescuer.reviveTarget=team.get(0).id;
        r.revive(rescuer,.05,5000);assertThat(rescuer.revives).isEqualTo(1);
        r.damageMob(boss,1000,team.get(0).id,5100);
        assertThat(team.get(0).qualifiedBossKills).isEqualTo(1);assertThat(rescuer.qualifiedBossKills).isEqualTo(1);assertThat(team.get(2).qualifiedBossKills).isZero();
    }
    @Test void weeklyBoundaryUsesMondayFiveKoreaAndPointsUseFullSeconds(){
        assertThat(SurvivalResults.weekStart(Instant.parse("2026-10-25T19:59:59Z"))).isEqualTo(Instant.parse("2026-10-18T20:00:00Z"));
        assertThat(SurvivalResults.weekStart(Instant.parse("2026-10-25T20:00:00Z"))).isEqualTo(Instant.parse("2026-10-25T20:00:00Z"));
        assertThat(SurvivalResults.score(120,10,1)).isEqualTo(640);assertThat(SurvivalResults.timeCoins(29)).isZero();assertThat(SurvivalResults.timeCoins(60)).isEqualTo(20);
        var r=solo();r.elapsed=120;r.bossKills=1;r.players.values().iterator().next().kills=10;
        assertThat(r.view(r.host,5000,false).get("score")).isEqualTo(640);
    }
}
