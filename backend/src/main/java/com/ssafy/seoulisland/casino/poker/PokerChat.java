package com.ssafy.seoulisland.casino.poker;

import java.text.Normalizer;
import java.util.UUID;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Component;
import com.ssafy.seoulisland.island.*;
import com.ssafy.seoulisland.admin.report.AutomaticChatReportService;
import com.ssafy.seoulisland.mvp.ApiProblem;

@Component
public class PokerChat {
    private final ObjectProvider<IslandChatGate> gates;
    private final IslandChatLog log;
    private final AutomaticChatReportService reports;
    private final ChatSpamGuard spam=ChatSpamGuard.islandDefaults();

    @org.springframework.beans.factory.annotation.Autowired
    public PokerChat(ObjectProvider<IslandChatGate> gates,IslandChatLog log,AutomaticChatReportService reports){this.gates=gates;this.log=log;this.reports=reports;}
    PokerChat(){this.gates=null;this.log=null;this.reports=null;}

    String prepare(String raw,ChatSpamGuard.State state,long now){
        String text=raw==null?"":Normalizer.normalize(raw,Normalizer.Form.NFKC).strip();
        if(text.isEmpty()||text.codePointCount(0,text.length())>80||text.codePoints().anyMatch(Character::isISOControl))
            throw new ApiProblem(422,"POKER_CHAT_INVALID","채팅은 1~80자로 입력해 주세요");
        text=ChatSensitive.mask(text);
        String refusal=spam.check(state,text,now);
        if(refusal!=null)throw new ApiProblem(429,"CHAT_SPAM",refusal);
        return text;
    }

    String moderate(UUID player,String name,UUID room,String text,long now){
        if(gates!=null)for(IslandChatGate gate:gates.orderedStream().toList()){
            String refusal=gate.chatRefusal(player);if(refusal!=null)throw new ApiProblem(403,"CHAT_MUTED",refusal);
        }
        String censored=TextFilter.censor(text);
        var line=new IslandChatLog.Line(player,player.toString(),name,"poker:"+room,text,now);
        if(reports!=null&&!censored.equals(text))reports.report(UUID.randomUUID(),line,censored);
        if(log!=null)log.record(new IslandChatLog.Line(player,player.toString(),name,"poker:"+room,censored,now));
        return censored;
    }
}
