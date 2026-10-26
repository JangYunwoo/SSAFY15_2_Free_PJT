package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

class BattleBotsTest {
    BattleMatch room(long seed){
        var r=new BattleMatch(1000,new Random(seed));var id=UUID.randomUUID();
        r.join(id,"tester",new JsonMapper().readTree("{}"),null,1000);r.attach(id,"human",1000);r.addPracticeBots(1000);return r;
    }
    void advance(BattleMatch r,int ms){for(int i=0;i<ms&&r.phase.equals("playing");i+=50)r.tick(r.lastStep+50);}
    @Test void oneHumanAndSevenDisclosedBotsStartEmptyThenActuallyLootWeapons(){
        var r=room(7);assertThat(r.players.values().stream().filter(p->p.bot).count()).isEqualTo(7);assertThat(r.canStart()).isTrue();
        r.start(1000);for(var p:r.players.values()){assertThat(p.gun()).isNull();assertThat(p.ammo.values()).allMatch(v->v==0);}
        r.tick(4050);Set<UUID> armed=new HashSet<>();
        for(int i=0;i<100;i++){advance(r,50);for(var p:r.players.values())if(p.bot&&p.gun()!=null)armed.add(p.id);}
        assertThat(armed).as("Each bot must loot a weapon, including any bot eliminated before five seconds").hasSize(7);
        var view=new JsonMapper().valueToTree(r.view(r.host,r.lastStep,true));assertThat(view.path("practice").asBoolean()).isTrue();
        assertThat(view.path("players").valueStream().filter(p->p.path("bot").asBoolean()).count()).isEqualTo(7);
        assertThat(r.players.values()).allMatch(p->BattleRules.walkable(p.x,p.z));
    }
    @Test void navigationDetoursAroundExpandedCoverWithoutCrossingIt(){
        var path=BattleNavigation.path(-6,18,6,18);assertThat(path).isNotEmpty();double x=-6,z=18;
        for(double[] point:path){assertThat(BattleNavigation.clear(x,z,point[0],point[1])).isTrue();x=point[0];z=point[1];}
        assertThat(x).isEqualTo(6);assertThat(z).isEqualTo(18);
    }
    @Test void botsCannotShootEmptyGunsOrCreateReserveAmmunition(){
        var r=room(2);r.start(1000);r.tick(4050);r.loot.clear();var bot=r.players.values().stream().filter(p->p.bot).findFirst().orElseThrow();
        bot.x=70;bot.z=70;bot.guns[0]=new BattleMatch.Gun("pistol");bot.gun().magazine=0;var human=r.member(r.host);human.x=70;human.z=60;
        advance(r,3000);assertThat(bot.gun().magazine).isZero();assertThat(bot.ammo.values()).allMatch(v->v==0);assertThat(r.bullets).noneMatch(b->b.owner.equals(bot.id));assertThat(human.hp).isEqualTo(100);
    }
    @Test void multipleCompleteSeededRoundsReachResultsThroughNormalCombatAndZoneRules(){
        for(long seed:new long[]{3,17,41}){
            var r=room(seed);r.start(1000);r.tick(4050);advance(r,481000);
            assertThat(r.phase).as("seed %s elapsed %s",seed,r.elapsed).isEqualTo("finished");
            assertThat(r.elapsed).isLessThanOrEqualTo(480.1);assertThat(r.players.values()).allMatch(p->p.placement>=1&&p.placement<=8&&Double.isFinite(p.x)&&Double.isFinite(p.z));
            assertThat(r.players.values().stream().mapToInt(p->p.kills).sum()).isPositive();assertThat(r.players.values().stream().mapToDouble(p->p.damage).sum()).isPositive();
            assertThat(r.players.values()).allMatch(p->p.ammo.values().stream().allMatch(v->v>=0));
            var transitions=new EnumMap<BattleBots.Mode,Integer>(BattleBots.Mode.class);for(var brain:r.bots.brains.values())brain.transitions.forEach((mode,count)->transitions.merge(mode,count,Integer::sum));
            assertThat(transitions.getOrDefault(BattleBots.Mode.SEEK_COVER,0)+transitions.getOrDefault(BattleBots.Mode.RETREAT,0)).isPositive();
            System.out.printf("BOT ROUND seed=%d finishedAt=%.2fs kills=%d humanRank=%d zoneDamage=%.1f heard=%d hurt=%d modes=%s%n",seed,r.elapsed,r.players.values().stream().mapToInt(p->p.kills).sum(),r.member(r.host).placement,r.bots.brains.values().stream().mapToDouble(b->b.zoneDamage).sum(),r.bots.brains.values().stream().mapToInt(b->b.heardCount).sum(),r.bots.brains.values().stream().mapToInt(b->b.hurtCount).sum(),transitions);
        }
    }
}
