package com.ssafy.seoulisland.survival;
import static org.assertj.core.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

class BattleJourneyTest {
 final JsonMapper json=new JsonMapper();
 BattleMatch room(){var r=new BattleMatch(1000,new Random(3));for(int i=0;i<4;i++){var id=UUID.randomUUID();r.join(id,"p"+i,json.readTree("{}"),null,1000);r.attach(id,"s"+i,1000);}r.start(1000);r.tick(4050);return r;}
 @Test void resultLoadoutIsFrozenBeforeEliminationDropsWeapons(){var r=room();var p=r.players.values().iterator().next();p.guns[0]=new BattleMatch.Gun("rifle");p.guns[0].mods.put("power",2);r.hurt(p,100,null);assertThat(p.guns[0]).isNull();var own=json.valueToTree(r.view(p.id,6000,false)).path("telemetry");assertThat(own.path("loadout").get(0).path("category").asText()).isEqualTo("rifle");assertThat(own.path("loadout").get(0).path("mods").path("power").asInt()).isEqualTo(2);r.elapsed=50;assertThat(json.valueToTree(r.view(p.id,60000,false)).path("telemetry")).isEqualTo(own);}
 @Test void categoryShotDamageAndKillUseTheShotWeaponEvenAfterSwitch(){var r=room();var p=r.players.values().iterator().next();var victim=r.players.values().stream().skip(1).findFirst().orElseThrow();p.guns[0]=new BattleMatch.Gun("pistol");r.shoot(p);p.guns[1]=new BattleMatch.Gun("rifle");p.slot=1;r.hurt(victim,100,p,"pistol",4);var stats=json.valueToTree(p.telemetry.view(p,r.elapsed)).path("categories").get(0);assertThat(stats.path("category").asText()).isEqualTo("pistol");assertThat(stats.path("shots").asInt()).isEqualTo(1);assertThat(stats.path("damage").asDouble()).isEqualTo(100);assertThat(stats.path("kills").asInt()).isEqualTo(1);}
 @Test void successfulUpgradeAppearsOnceWithCategoryLevelAndTime(){var r=room();var p=r.players.values().iterator().next();p.guns[0]=new BattleMatch.Gun("pistol");p.chips=2;p.upgradeGun=p.gun().id;p.choices=List.of("power");r.elapsed=12.3;r.applyUpgrade(p,"power");r.applyUpgrade(p,"power");assertThat(p.telemetry.upgrades).hasSize(1);assertThat(p.telemetry.upgrades.getFirst()).containsEntry("category","pistol").containsEntry("kind","power").containsEntry("level",1).containsEntry("at",12.3);}
 @Test void privateGrowthIsNotAddedToOtherPlayerRows(){var r=room();var p=r.players.values().iterator().next();p.guns[0]=new BattleMatch.Gun("shotgun");p.telemetry.shot("shotgun");var live=json.valueToTree(r.view(p.id,6000,true));assertThat(live.has("telemetry")).isFalse();r.hurt(p,100,null);var view=json.valueToTree(r.view(p.id,6000,true));assertThat(view.path("players").valueStream().anyMatch(row->row.has("telemetry")||row.has("categories")||row.has("upgrades")||row.has("loadout"))).isFalse();assertThat(view.path("telemetry").path("categories").size()).isEqualTo(1);}
}
