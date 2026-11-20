package com.ssafy.seoulisland.agent;

import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.*;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.ssafy.seoulisland.island.Island;

class AgentDemoPeerChatTest {
    final UUID a=UUID.randomUUID(),b=UUID.randomUUID(),human=UUID.randomUUID();
    final AgentAccounts accounts=mock(AgentAccounts.class);
    final AgentChatTurns turns=mock(AgentChatTurns.class);
    final AgentConversation conversations=mock(AgentConversation.class);
    final Island island=mock(Island.class);
    final AgentDemoDialogue dialogue=new AgentDemoDialogue(true);
    final AtomicLong time=new AtomicLong(1000);
    AgentDemoPeerChat service;
    Island.ConversationResident resident(UUID id,double x,String place){return new Island.ConversationResident(id,"m"+id,id.equals(a)?"신예지":"김은혜",place,x,0,"conn"+id);}
    @BeforeEach void setup(){
        when(accounts.isAgent(any())).thenReturn(true);when(turns.playerByName("김은혜")).thenReturn(b);
        when(island.conversationResidents()).thenReturn(List.of(resident(a,0,"world"),resident(b,4,"world")));
        service=new AgentDemoPeerChat(accounts,turns,conversations,island,dialogue);service.clock(time::get);
    }
    @Test void oneTemplateExchangeReservesTheSharedQuietInterval(){
        assertThat((List<?>)service.script(a,"김은혜").get("script")).hasSize(3);
        assertThat((List<?>)service.script(a,"김은혜").get("script")).isEmpty();
        time.addAndGet(76_000);assertThat((List<?>)service.script(a,"김은혜").get("script")).hasSize(3);
    }
    @Test void simultaneousRunnersCannotStartTwoConversations() throws Exception {
        try(var pool=Executors.newFixedThreadPool(2)){
            var tasks=pool.invokeAll(List.of(()->service.script(a,"김은혜"),()->service.script(a,"김은혜")));
            int count=0;for(var task:tasks)if(!((List<?>)((Map<?,?>)task.get()).get("script")).isEmpty())count++;
            assertThat(count).isEqualTo(1);
        }
    }
    @Test void theDemoResidentNeverJoinsPeerSmallTalk(){
        var interview=mock(AgentDemoInterview.class);when(interview.active()).thenReturn(true);when(interview.agent()).thenReturn(b);
        service.interview(interview);
        assertThat((List<?>)service.script(a,"김은혜").get("script")).as("나현이 대답하는 쪽").isEmpty();
        when(interview.agent()).thenReturn(a);
        assertThat((List<?>)service.script(a,"김은혜").get("script")).as("나현이 말을 거는 쪽").isEmpty();
        when(interview.agent()).thenReturn(UUID.randomUUID());
        assertThat((List<?>)service.script(a,"김은혜").get("script")).as("다른 주민끼리는 그대로").hasSize(3);
    }
    @Test void missingDistantOrHumanPartnersAndUserOwnedAgentsStayQuiet(){
        when(island.conversationResidents()).thenReturn(List.of(resident(a,0,"world"),resident(b,100,"world")));
        assertThat((List<?>)service.script(a,"김은혜").get("script")).isEmpty();
        when(island.conversationResidents()).thenReturn(List.of(resident(a,0,"world"),resident(b,4,"space:other")));
        assertThat((List<?>)service.script(a,"김은혜").get("script")).isEmpty();
        when(island.conversationResidents()).thenReturn(List.of(resident(a,0,"world"),resident(b,4,"world")));
        when(conversations.talkingWith(a,null)).thenReturn(human);
        assertThat((List<?>)service.script(a,"김은혜").get("script")).isEmpty();
        when(conversations.talkingWith(a,null)).thenReturn(null);when(accounts.isAgent(b)).thenReturn(false);
        assertThat((List<?>)service.script(a,"김은혜").get("script")).isEmpty();
    }
    @Test void theFlagDisablesTemplatesWithoutConsultingThePartner(){
        var off=new AgentDemoPeerChat(accounts,turns,conversations,island,new AgentDemoDialogue(false));
        assertThat(off.script(a,"김은혜")).containsEntry("enabled",false);verifyNoInteractions(turns);
    }
    @Test void everyOpenerHasACoherentReplyAndClosingForBothSpeechStyles(){
        for(UUID first:List.of(new UUID(0,1),new UUID(0,2)))for(int i=0;i<dialogue.openers().size();i++){
            var script=dialogue.peerScript(first,b,i,1000+i);assertThat(script).as("topic "+i).hasSize(3);
            assertThat(script).allSatisfy(line->assertThat(line.get("text")).isNotBlank().doesNotContain("{"));
        }
    }
}
