package com.ssafy.seoulisland.survival;

import java.util.UUID;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Component;
import com.ssafy.seoulisland.admin.report.AutomaticChatReportService;
import com.ssafy.seoulisland.island.IslandChatGate;
import com.ssafy.seoulisland.island.IslandChatLog;
import com.ssafy.seoulisland.island.TextFilter;

@Component
public class BattleChatModeration {
    record Result(String text,String refusal) {}
    private final ObjectProvider<IslandChatGate> gates;
    private final IslandChatLog log;
    private final AutomaticChatReportService reports;

    public BattleChatModeration(ObjectProvider<IslandChatGate> gates,IslandChatLog log,AutomaticChatReportService reports){
        this.gates=gates;this.log=log;this.reports=reports;
    }
    BattleChatModeration(){this.gates=null;this.log=null;this.reports=null;}

    Result moderate(UUID playerId,String publicId,String name,String place,String text,long now){
        if(gates!=null)for(IslandChatGate gate:gates.orderedStream().toList()){
            String refusal=gate.chatRefusal(playerId);if(refusal!=null)return new Result(null,refusal);
        }
        String censored=TextFilter.censor(text);
        var original=new IslandChatLog.Line(playerId,publicId,name,place,text,now);
        if(reports!=null&&!censored.equals(text))try{reports.report(UUID.randomUUID(),original,censored);}
        catch(RuntimeException failure){return new Result(null,"채팅을 확인하지 못했어요. 잠시 뒤 다시 보내 주세요.");}
        if(log!=null)log.record(new IslandChatLog.Line(playerId,publicId,name,place,censored,now));
        return new Result(censored,null);
    }
}
