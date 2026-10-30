package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

class BattleChatTest {
    final JsonMapper json=new JsonMapper();
    BattleMatch room(String mode){
        long now=1_000;var room=new BattleMatch(now,new Random(7));room.gameMode=mode;
        for(int i=0;i<4;i++){UUID id=UUID.randomUUID();room.join(id,"참가자 "+i,json.readTree("{}"),null,now);room.member(id).team=i<2?1:2;room.attach(id,"chat-"+i,now);}
        return room;
    }
    Map<String,Object> send(BattleMatch room,BattleMatch.Fighter sender,String text,long now){var draft=room.beginChat(sender.id,text,now);return draft==null?null:room.finishChat(draft,draft.text(),now);}
    @Test void lobbyAndFinishedChatReachEveryoneWhileLiveTeamChatStaysOnTheTeam(){
        var room=room("team");var players=new ArrayList<>(room.players.values());
        var lobby=send(room,players.get(0),"  모두 안녕  ",2_000);assertThat(lobby).containsEntry("scope","all").containsEntry("text","모두 안녕");
        room.phase="playing";var team=send(room,players.get(0),"블루만 보여요",3_000);assertThat(team).containsEntry("scope","team").containsEntry("team",1);
        assertThat(room.chatHistory(players.get(1).id)).contains(team);assertThat(room.chatHistory(players.get(2).id)).doesNotContain(team).contains(lobby);
        room.phase="finished";assertThat(send(room,players.get(2),"수고했어요",4_000)).containsEntry("scope","all");
    }
    @Test void soloCombatIsDisabledAndMessagesAreRateLimitedValidatedAndBounded(){
        var room=room("solo");var sender=room.players.values().iterator().next();room.phase="playing";
        assertThatThrownBy(()->room.beginChat(sender.id,"안녕",2_000)).hasMessageContaining("개인전");room.phase="waiting";
        assertThat(send(room,sender,"첫 메시지",2_000)).isNotNull();assertThat(room.beginChat(sender.id,"도배",2_100)).isNull();
        assertThatThrownBy(()->room.beginChat(sender.id,"가".repeat(81),2_600)).hasMessageContaining("1~80자");
        for(int i=0;i<35;i++)send(room,sender,"메시지 "+i,3_000+i*501L);
        assertThat(room.chatMessages).hasSize(30);assertThat(room.chatMessages.getLast()).containsEntry("text","메시지 34");
    }
}
