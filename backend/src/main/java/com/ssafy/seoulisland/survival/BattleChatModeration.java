package com.ssafy.seoulisland.survival;

import java.time.Duration;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Component;
import com.ssafy.seoulisland.admin.report.AutomaticChatReportService;
import com.ssafy.seoulisland.game.room.RoomChatModeration;
import com.ssafy.seoulisland.island.ChatSpamGuard;
import com.ssafy.seoulisland.island.IslandChatGate;
import com.ssafy.seoulisland.island.IslandChatLog;

@Component
public class BattleChatModeration {
    record Result(String text,String refusal) {}
    /** 거르기 · 기록은 게임방 공통 ({@link RoomChatModeration}) */
    private final RoomChatModeration rooms;

    public BattleChatModeration(ObjectProvider<IslandChatGate> gates,IslandChatLog log,AutomaticChatReportService reports){
        this.rooms=new RoomChatModeration(gates,log,reports);
    }
    BattleChatModeration(){this.rooms=new RoomChatModeration();}
    /** 배틀 도배 기준 — 급한 팀 연락이라 섬보다 덜 엄격 (같은 말 5번째 · 10초에 10개). 메모리 전용 */
    private ChatSpamGuard spamGuard=ChatSpamGuard.battleDefaults();
    @Autowired
    void chatSpam(@Value("${app.chat.spam.battle.repeat:5}") int repeat,@Value("${app.chat.spam.battle.burst:10}") int burst,
            @Value("${app.chat.spam.battle.window:10s}") Duration window,@Value("${app.chat.spam.battle.block:10s}") Duration block,
            @Value("${app.chat.spam.battle.repeat-reset:30s}") Duration repeatReset){
        this.spamGuard=new ChatSpamGuard(repeat,burst,window,block,repeatReset);
    }
    ChatSpamGuard spamGuard(){return spamGuard;}

    Result moderate(UUID playerId,String publicId,String name,String place,String text,long now){
        var result=rooms.moderate(playerId,publicId,name,place,text,now);
        return new Result(result.text(),result.refusal());
    }
}
