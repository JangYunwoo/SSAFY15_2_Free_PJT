package com.ssafy.seoulisland.agent;

import java.util.*;
import java.util.concurrent.ThreadLocalRandom;
import org.springframework.stereotype.Service;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;

/** One island-wide template exchange per quiet interval, shared even across runner processes. */
@Service
public class AgentDemoPeerChat {
    private final AgentAccounts accounts;
    private final AgentChatTurns turns;
    private final AgentConversation conversations;
    private final Island island;
    private final AgentDemoDialogue dialogue;
    private long nextAt;
    private int lastTopic=-1;
    private java.util.function.LongSupplier now=System::currentTimeMillis;
    public AgentDemoPeerChat(AgentAccounts accounts,AgentChatTurns turns,AgentConversation conversations,Island island,AgentDemoDialogue dialogue){
        this.accounts=accounts;this.turns=turns;this.conversations=conversations;this.island=island;this.dialogue=dialogue;
    }
    void clock(java.util.function.LongSupplier clock){now=clock;}
    /** 2026-11-20 시연: 나현(시연 주민)은 주민끼리 잡담에 말하는 쪽으로도, 대답하는 쪽으로도 끼지 않는다. */
    private AgentDemoInterview interview;
    @org.springframework.beans.factory.annotation.Autowired(required=false) void interview(AgentDemoInterview value){interview=value;}
    private boolean demoResident(UUID player){
        return player!=null && interview!=null && interview.active() && player.equals(interview.agent());
    }
    public Map<String,Object> script(UUID speaker,String partner){return script(speaker,partner,null);}
    public synchronized Map<String,Object> script(UUID speaker,String partner,String activity){
        if(!accounts.isAgent(speaker))throw new ApiProblem(403,"NOT_AN_AGENT","에이전트 계정만 쓸 수 있습니다.");
        if(!dialogue.enabled())return Map.of("enabled",false,"script",List.of());
        if(partner==null || partner.isBlank() || partner.length()>30)throw new ApiProblem(400,"INVALID_PARTNER","대화 상대를 확인해 주세요.");
        long time=now.getAsLong();
        if(time<nextAt)return Map.of("enabled",true,"script",List.of());
        UUID other=turns.playerByName(partner);
        if(other==null || other.equals(speaker) || !accounts.isAgent(other) || demoResident(speaker) || demoResident(other))return Map.of("enabled",true,"script",List.of());
        var residents=island.conversationResidents();
        var a=residents.stream().filter(r->r.playerId().equals(speaker)).findFirst().orElse(null);
        var b=residents.stream().filter(r->r.playerId().equals(other)).findFirst().orElse(null);
        if(a==null || b==null || !a.place().equals(b.place()) || Math.hypot(a.x()-b.x(),a.z()-b.z())>18
                || conversations.talkingWith(speaker,null)!=null || conversations.talkingWith(other,null)!=null)
            return Map.of("enabled",true,"script",List.of());
        int topic=ThreadLocalRandom.current().nextInt(dialogue.openers().size());
        if(topic==lastTopic)topic=(topic+1)%dialogue.openers().size();
        var script=dialogue.peerScript(speaker,other,topic,time,activity);
        if(!script.isEmpty()){lastTopic=topic;nextAt=time+35_000+ThreadLocalRandom.current().nextLong(40_001);}
        return Map.of("enabled",true,"script",script);
    }
}
