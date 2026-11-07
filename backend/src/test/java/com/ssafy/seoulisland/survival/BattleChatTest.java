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
    @Test void onlyWaitingPlayersCanSendOrReadChatEvenWhenModerationFinishesLate(){
        for(String mode:List.of("solo","team")){
            var room=room(mode);var sender=room.players.values().iterator().next();
            var lobby=send(room,sender,"안녕",2_000);
            assertThat(room.chatHistory(sender.id)).contains(lobby);
            var pending=room.beginChat(sender.id,"출발",3_000);
            for(String phase:List.of("countdown","playing","finished")){
                room.phase=phase;
                assertThatThrownBy(()->room.beginChat(sender.id,"안녕",4_000)).hasMessageContaining("대기실");
                assertThat(room.finishChat(pending,pending.text(),4_000)).isNull();
                assertThat(room.chatHistory(sender.id)).isEmpty();
            }
        }
    }
    @Test void soloCombatIsDisabledAndMessagesAreRateLimitedValidatedAndBounded(){
        var room=room("solo");var sender=room.players.values().iterator().next();room.phase="playing";
        assertThatThrownBy(()->room.beginChat(sender.id,"안녕",2_000)).hasMessageContaining("대기실");room.phase="waiting";
        assertThat(send(room,sender,"첫 메시지",2_000)).isNotNull();assertThat(room.beginChat(sender.id,"도배",2_100)).isNull();
        assertThatThrownBy(()->room.beginChat(sender.id,"가".repeat(81),2_600)).hasMessageContaining("1~80자");
        for(int i=0;i<35;i++)send(room,sender,"메시지 "+i,3_000+i*1_100L);
        assertThat(room.chatMessages).hasSize(30);assertThat(room.chatMessages.getLast()).containsEntry("text","메시지 34");
    }
    @Test void lobbyChatStopsRepeatsAndFloods(){
        var room=room("team");var sender=room.players.values().iterator().next();
        // 같은 말 4번까지는 급한 연락으로 통과, 5번째 연속은 보낸 사람에게만 거절 안내
        for(int i=0;i<4;i++)assertThat(send(room,sender,"뒤에 적!",2_000+i*600L)).isNotNull();
        assertThatThrownBy(()->room.beginChat(sender.id,"뒤에  적",5_000)).hasMessageContaining("같은 말");
        assertThat(send(room,sender,"오른쪽",5_600)).isNotNull();
        // 10초에 10개 (위에서 5개) → 11번째에서 막힘
        for(int i=0;i<5;i++)assertThat(send(room,sender,"위치 "+i,6_200+i*600L)).isNotNull();
        assertThatThrownBy(()->room.beginChat(sender.id,"하나 더",9_200)).hasMessageContaining("초 뒤에");
        assertThatThrownBy(()->room.beginChat(sender.id,"아직",15_000)).hasMessageContaining("초 뒤에");
        assertThat(send(room,sender,"이제 됨",19_300)).isNotNull();
    }
    @Test void phoneAndAccountNumbersAreMaskedBeforeAnyoneSeesThem(){
        var room=room("team");var sender=room.players.values().iterator().next();
        assertThat(send(room,sender,"연락 010-1234-5678",2_000)).containsEntry("text","연락 [가림]");
        assertThat(room.chatMessages.toString()).doesNotContain("5678");
    }
}
