package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;

class SurvivalRewardsTest {
    SurvivalMatch.Fighter fighter(){return new SurvivalMatch.Fighter(UUID.randomUUID(),"테스트",null,null,1_000);}
    Random rolls(double grade){return new Random(){int n;@Override public double nextDouble(){return n++%2==0?0:grade;}};}
    @Test void levelBandsAndRarityBoundariesMatchPublishedOdds(){
        for(int level:List.of(2,4))assertThat(SurvivalRewards.weights(level).toString()).isEqualTo("[80,20,0]");
        for(int level:List.of(5,9))assertThat(SurvivalRewards.weights(level).toString()).isEqualTo("[55,40,5]");
        assertThat(SurvivalRewards.weights(10).toString()).isEqualTo("[30,50,20]");
        assertThat(SurvivalRewards.roll(fighter(),2,rolls(.8))).allMatch(c->c.rarity().equals("rare"));
        assertThat(SurvivalRewards.roll(fighter(),6,rolls(.95))).allMatch(c->c.rarity().equals("legendary"));
        assertThat(SurvivalRewards.roll(fighter(),11,rolls(.3))).allMatch(c->c.rarity().equals("rare"));
        assertThat(SurvivalRewards.roll(fighter(),11,rolls(.8))).allMatch(c->c.rarity().equals("legendary"));
    }
    @Test void milestonesGuaranteeRareAndOffersNeverRepeatKinds(){
        for(int level:List.of(5,10,15,20)){
            var cards=SurvivalRewards.roll(fighter(),level,rolls(0));assertThat(cards).hasSize(3);
            assertThat(cards.stream().map(SurvivalRewards.Card::kind).distinct()).hasSize(3);
            assertThat(cards).anyMatch(c->c.rarity().equals("rare"));assertThat(cards).allMatch(c->c.level()==level);
        }
    }
    @Test void saturatedAbilitiesAndUnneededHealingAreExcluded(){
        var p=fighter();p.crit=p.range=p.dash=p.sustain=5;p.burst=p.pellets=5;p.rate=2.5;p.speed=1.7;p.maxHp=p.hp=10;
        assertThat(SurvivalRewards.roll(p,10,rolls(0))).extracting(SurvivalRewards.Card::kind).containsExactly("power");
        p.hp=9;assertThat(SurvivalRewards.available(p)).containsExactly("power","heal");
    }
    @Test void strongerTiersAndCapsApplyOnServer(){
        for(String rarity:List.of("common","rare","legendary")){
            var p=fighter();SurvivalRewards.apply(p,new SurvivalRewards.Card("test","power",rarity,10));
            assertThat(p.damage).isEqualTo(1+SurvivalRewards.tier(rarity).path("power").asDouble());
        }
        var p=fighter();p.burst=p.pellets=4;p.rate=2.4;p.speed=1.65;p.maxHp=9;p.hp=1;
        for(String kind:List.of("burst","pellets","haste","speed","heal"))SurvivalRewards.apply(p,new SurvivalRewards.Card("test",kind,"legendary",10));
        assertThat(p.burst).isEqualTo(5);assertThat(p.pellets).isEqualTo(5);assertThat(p.rate).isEqualTo(2.5);assertThat(p.speed).isEqualTo(1.7);assertThat(p.maxHp).isEqualTo(10);assertThat(p.hp).isEqualTo(6);
        assertThat(p.damage).isCloseTo(1.16*1.16,within(1e-9));
    }
    @Test void reconnectKeepsCardsAndOldOrOtherPlayersCardCannotBeSelected(){
        var r=new SurvivalMatchTest();var match=r.playing(r.a,r.b);var p=match.member(r.a);p.pending=1;p.level=5;p.rewardLevels.add(5);match.openUpgrade(p,5_000);
        var cards=p.offers;match.view(r.a,5_001,true);match.detach(r.a,r.a.toString(),5_100);match.attach(r.a,"new",5_500);
        assertThat(p.offers).isSameAs(cards);assertThat(p.upgradeUntil).isEqualTo(13_000);
        assertThatThrownBy(()->match.choose(r.a,"power",6_000)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(()->match.choose(r.b,cards.getFirst().id(),6_000)).isInstanceOf(IllegalArgumentException.class);
        String id=cards.getFirst().id();match.choose(r.a,id,6_000);assertThat(p.pending).isZero();assertThat(p.offers).isEmpty();
        assertThatThrownBy(()->match.choose(r.a,id,6_001)).isInstanceOf(IllegalArgumentException.class);
    }
    @Test void queuedLevelsKeepTheirOwnMilestoneAndOriginalDeadline(){
        var r=new SurvivalMatch("연속 강화",2,1_000,rolls(0));var p=r.join(UUID.randomUUID(),"나",null,null,1_000);
        p.level=5;p.pending=2;p.rewardLevels.addAll(List.of(4,5));r.openUpgrade(p,5_000);
        assertThat(p.offers).allMatch(c->c.level()==4&&c.rarity().equals("common"));String previous=p.offers.getFirst().id();
        r.choose(p.id,previous,6_000);assertThat(p.offers).allMatch(c->c.level()==5);assertThat(p.offers).anyMatch(c->c.rarity().equals("rare"));assertThat(p.upgradeUntil).isEqualTo(13_000);
        assertThatThrownBy(()->r.choose(p.id,previous,6_100)).isInstanceOf(IllegalArgumentException.class);
    }
    @Test void downedPlayerDefersOfferUntilRevivedButKeepsEarnedRewardLevel(){
        var r=new SurvivalMatchTest();var match=r.playing(r.a,r.b);var p=match.member(r.a);p.down=true;p.hp=0;p.level=4;p.needXp=432;p.xp=426;
        match.award(r.mob(match,1,r.a),r.b,5_000);assertThat(p.rewardLevels).containsExactly(5);assertThat(p.offers).isEmpty();
        p.down=false;p.hp=2;match.openUpgrade(p,6_000);assertThat(p.offers).allMatch(c->c.level()==5);assertThat(p.offers).anyMatch(c->SurvivalRewards.rank(c)>=1);
    }
    @Test void timeoutConsumesAllQueuedRewardsWithoutExtendingProtection(){
        var r=new SurvivalMatch("자동 선택",2,1_000,rolls(0));var p=r.join(UUID.randomUUID(),"나",null,null,1_000);
        p.level=5;p.pending=2;p.rewardLevels.addAll(List.of(4,5));r.openUpgrade(p,5_000);r.autoUpgrade(p,13_000);
        assertThat(p.damage).isCloseTo(1.22*1.32,within(1e-9));assertThat(p.pending).isZero();assertThat(p.upgradeUntil).isZero();assertThat(p.offers).isEmpty();assertThat(p.rewardLevels).isEmpty();
    }
}
