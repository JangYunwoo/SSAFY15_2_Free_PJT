package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

class BattleFpsBridgeTest {
    final JsonMapper json=new JsonMapper();

    @Test void roomsOptInToKnownFpsMaps() {
        assertThat(BattleFpsBridge.mapChoice(json.readTree("{}"))).isEqualTo("garden");
        assertThat(BattleFpsBridge.mapChoice(json.readTree("{\"mapId\":\"classic\"}"))).isEqualTo("classic");
        assertThatThrownBy(()->BattleFpsBridge.mapChoice(json.readTree("{\"combatEngine\":\"classic\"}"))).isInstanceOf(IllegalArgumentException.class);
        assertThat(BattleFpsBridge.mapChoice(json.readTree("{\"combatEngine\":\"fps\"}"))).isEqualTo("garden");
        assertThat(BattleFpsBridge.mapChoice(json.readTree("{\"combatEngine\":\"fps\",\"mapId\":\"aurora\"}"))).isEqualTo("aurora");
        assertThatThrownBy(()->BattleFpsBridge.mapChoice(json.readTree("{\"combatEngine\":\"fps\",\"mapId\":\"bad\"}"))).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(()->BattleFpsBridge.mapChoice(json.readTree("{\"combatEngine\":\"unknown\"}"))).isInstanceOf(IllegalArgumentException.class);
    }

    @Test void lobbyStartsOneSimulationAndPersistsOnlyTheWorkerResult() {
        BattleMatch room=new BattleMatch(100,new Random(1));
        room.fps=new BattleFpsBridge.Match("garden");room.manualStart=true;
        UUID a=UUID.randomUUID(), b=UUID.randomUUID();
        for(UUID id:List.of(a,b)){
            room.join(id,"player",null,null,100);
            room.attach(id,id.toString(),100);room.ready(id,true);
        }
        room.start(100);room.tick(3200);room.tick(9500);
        assertThat(room.phase).isEqualTo("playing");
        assertThat(room.elapsed).isZero();assertThat(room.loot).isEmpty();
        room.input(a,4,1,1,1,1,true,9500);
        assertThat(room.member(a).lastSeq).isEqualTo(-1);
        assertThatThrownBy(()->room.action(a,"heal",0,"","",9500)).isInstanceOf(IllegalArgumentException.class);
        assertThat(room.lobbyDetails()).containsEntry("mapId","garden");
        var winner=BattleMatch.map("id",a,"hp",40,"damage",100,"kills",1,"placement",1,"survived",22,"engaged",true,"left",false);
        var loser=BattleMatch.map("id",b,"hp",0,"damage",60,"kills",0,"placement",2,"survived",22,"engaged",true,"left",false);
        var report=BattleMatch.map("phase","finished","endReason","last_standing","elapsed",22,"players",List.of(winner,loser));
        var wrong=BattleMatch.map("phase","finished","endReason","last_standing","elapsed",22,"players",List.of(winner,winner));
        assertThatThrownBy(()->BattleFpsBridge.applyReport(room,json.valueToTree(wrong),9500)).isInstanceOf(IllegalArgumentException.class);
        assertThat(room.phase).isEqualTo("playing");
        BattleFpsBridge.applyReport(room,json.valueToTree(report),9500);
        var result=BattleStore.resultOf(room);
        assertThat(result.elapsedSeconds()).isEqualTo(22);assertThat(result.endReason()).isEqualTo("last_standing");
        assertThat(result.rows().getFirst()).isEqualTo(new BattleStore.Row(a,1,1,100,22,false,true));
        assertThat(result.rows().getLast().placement()).isEqualTo(2);
    }
}
