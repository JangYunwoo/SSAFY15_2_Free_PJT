package com.ssafy.seoulisland.stairs;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;
import java.util.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import com.ssafy.seoulisland.agent.*;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.Island;
import tools.jackson.databind.json.JsonMapper;

class StairsAgentCohortsTest {
    final AgentAccounts accounts=mock(AgentAccounts.class);
    final AgentLeases leases=mock(AgentLeases.class);
    final AgentRoster roster=mock(AgentRoster.class);
    final AgentChatTurns turns=mock(AgentChatTurns.class);
    final Island island=mock(Island.class);
    final JdbcClient db=mock(JdbcClient.class,RETURNS_DEEP_STUBS);
    final StairsRelayService service=new StairsRelayService(JsonMapper.builder().build());
    final StairsAgentCohorts cohorts=new StairsAgentCohorts(service,accounts,leases,roster,island,db,turns);
    final UUID user=UUID.randomUUID();
    final List<UUID> agents=List.of(UUID.randomUUID(),UUID.randomUUID(),UUID.randomUUID());
    UUID room;
    PlayerPrincipal principal(UUID id){return new PlayerPrincipal(UUID.randomUUID(),id,"resident");}
    @BeforeEach @SuppressWarnings({"unchecked","rawtypes"}) void setup(){
        cohorts.enabled=true;
        cohorts.cohortEnabled=true;
        when(db.sql(startsWith("SELECT center_x")).query(any(RowMapper.class)).single()).thenReturn(Map.of("x",0d,"z",0d));
        when(db.sql(startsWith("SELECT EXISTS")).param(anyString()).query(Boolean.class).single()).thenReturn(false);
        when(island.conversationAllowed(any())).thenReturn(true);
        when(turns.relation(any(),any(),anyBoolean())).thenReturn(new AgentChatTurns.Relation("stranger","polite"));
        var residents=new ArrayList<Island.ConversationResident>();
        residents.add(new Island.ConversationResident(user,"human","human","mini:stairsrelay",0,0,"owner-session"));
        for(UUID id:agents){
            when(accounts.isAgent(id)).thenReturn(true);
            when(leases.view(id)).thenReturn(Map.of("active",true,"token",1L));
            when(roster.dutyOf(id)).thenReturn(new AgentRoster.Duty(true,null,"test"));
            residents.add(new Island.ConversationResident(id,id.toString(),"AI","world",1,1,"executor"));
        }
        when(island.conversationResidents()).thenReturn(residents);
        room=(UUID)service.create(principal(user),"cohort",2,null).get("id");
        service.room(room).attach(user,"human-socket",System.currentTimeMillis());
    }
    StairsAgentCohorts.Invite invite(){return new StairsAgentCohorts.Invite(UUID.randomUUID(),agents);}
    @Test void separateFlagBlocksNewInvitationsEvenWhenConversationInteractionsAreEnabled(){
        cohorts.cohortEnabled=false;
        assertThatThrownBy(()->cohorts.eligible(user,room)).hasMessage("지금은 친구를 초대할 수 없어요.");
        assertThatThrownBy(()->cohorts.invite(user,room,invite())).hasMessage("지금은 친구를 초대할 수 없어요.");
        assertThatThrownBy(()->cohorts.join(principal(agents.getFirst()),room,new StairsAgentCohorts.Join(1L,null))).hasMessage("지금은 친구를 초대할 수 없어요.");
        assertThat(cohorts.invitations(agents.getFirst(),1)).isEmpty();
        assertThat(service.room(room).cohort).isNull();
        assertThat(service.me(user)).isNotNull();
        verify(island,never()).sendToPlayer(any(),any());
    }
    @Test void commonInteractionGateStillAppliesWhenCohortFlagIsEnabled(){
        cohorts.enabled=false;
        assertThatThrownBy(()->cohorts.invite(user,room,invite())).hasMessage("지금은 친구를 초대할 수 없어요.");
        assertThat(cohorts.invitations(agents.getFirst(),1)).isEmpty();
        assertThat(service.room(room).cohort).isNull();
    }
    @Test void invitationIsIdempotentAndReservesThreeAuthenticatedAccounts(){
        var request=invite();cohorts.invite(user,room,request);cohorts.invite(user,room,request);
        assertThat(service.room(room).cohort.agents()).containsOnlyKeys(agents);
        for(UUID id:agents){assertThat(cohorts.invitations(id,1)).hasSize(1);cohorts.join(principal(id),room,new StairsAgentCohorts.Join(1L,null));}
        assertThat(service.room(room).active()).hasSize(4);
        assertThat(service.room(room).cohortReady()).isFalse(); // HTTP join alone is not socket evidence.
        for(UUID id:agents)service.room(room).attach(id,id.toString(),System.currentTimeMillis());
        assertThat(service.room(room).cohortReady()).isTrue();
        assertThat(service.room(room).active().stream().filter(p->p.agent)).hasSize(3);
        verify(island,times(3)).sendToPlayer(any(),any());
    }
    @Test void rejectsDuplicatesNormalPlayersAndOrdinaryJoinBypass(){
        assertThatThrownBy(()->cohorts.invite(user,room,new StairsAgentCohorts.Invite(UUID.randomUUID(),List.of(agents.getFirst(),agents.getFirst(),agents.getLast())))).hasMessageContaining("서로 다른");
        when(accounts.isAgent(agents.getFirst())).thenReturn(false);
        assertThatThrownBy(()->cohorts.invite(user,room,invite())).hasMessage("친구의 접속 상태를 확인하지 못했어요.");
        when(accounts.isAgent(agents.getFirst())).thenReturn(true);cohorts.invite(user,room,invite());
        assertThatThrownBy(()->service.join(principal(agents.getFirst()),room,-1,null)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(()->cohorts.join(principal(UUID.randomUUID()),room,new StairsAgentCohorts.Join(1L,null))).isInstanceOf(RuntimeException.class);
    }
    @Test void staleCommandCannotCancelCurrentReservationButLeaseChangeClosesIt(){
        cohorts.invite(user,room,invite());var r=service.room(room);UUID id=agents.getFirst();
        assertThatThrownBy(()->cohorts.requireFence(r,id,"0")).isInstanceOf(RuntimeException.class);assertThat(r.cohortFailure).isNull();
        assertThatThrownBy(()->cohorts.leave(id,room,0L)).isInstanceOf(RuntimeException.class);assertThat(r.cohortFailure).isNull();
        assertThatThrownBy(()->service.userLeave(id,room)).isInstanceOf(RuntimeException.class);assertThat(r.cohortFailure).isNull();
        when(leases.view(id)).thenReturn(Map.of("active",true,"token",2L));
        assertThatThrownBy(()->cohorts.requireFence(r,id,"2")).isInstanceOf(RuntimeException.class);assertThat(r.cohortFailure).isEqualTo("초대한 친구의 접속 상태가 바뀌었어요");
    }
    @Test void uninvitedJoinCannotInvalidateSomeoneElsesCohort(){
        cohorts.invite(user,room,invite());var r=service.room(room);
        assertThatThrownBy(()->cohorts.join(principal(user),room,new StairsAgentCohorts.Join(1L,null))).hasMessage("초대된 친구만 참가할 수 있어요.");
        UUID outsider=UUID.randomUUID();
        when(accounts.isAgent(outsider)).thenReturn(true);
        when(leases.view(outsider)).thenReturn(Map.of("active",true,"token",1L));
        when(roster.dutyOf(outsider)).thenReturn(new AgentRoster.Duty(true,null,"test"));
        assertThatThrownBy(()->cohorts.join(principal(outsider),room,new StairsAgentCohorts.Join(1L,null))).hasMessage("초대된 친구만 참가할 수 있어요.");
        assertThat(r.cohortFailure).isNull();
        verify(leases,never()).view(outsider);
        for(UUID id:agents){cohorts.join(principal(id),room,new StairsAgentCohorts.Join(1L,null));r.attach(id,id.toString(),System.currentTimeMillis());}
        assertThat(r.cohortReady()).isTrue();
    }
    @Test void expiredInvitationAndSecondRoomAndBlockedRelationAreRejected(){
        when(turns.relation(eq(agents.getFirst()),eq(user),anyBoolean())).thenReturn(new AgentChatTurns.Relation("blocked","none"));
        assertThatThrownBy(()->cohorts.invite(user,room,invite())).hasMessageContaining("함께할 수 없는");
        when(turns.relation(any(),any(),anyBoolean())).thenReturn(new AgentChatTurns.Relation("stranger","polite"));
        cohorts.invite(user,room,invite());var r=service.room(room);var c=r.cohort;
        r.cohort=new StairsRelayMatch.Cohort(c.owner(),c.request(),c.agents(),c.ownerConnection(),0);
        assertThat(cohorts.invitations(agents.getFirst(),1)).isEmpty();
        assertThatThrownBy(()->cohorts.join(principal(agents.getFirst()),room,new StairsAgentCohorts.Join(1L,null))).hasMessageContaining("만료");
    }
}
