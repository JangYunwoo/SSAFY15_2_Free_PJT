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

/** 63빌딩 2:2 에 AI 주민 세 명 부르기 (4-1) — 성공 · 실패 양쪽 */
class StairsAgentCohortsTest {
    final AgentAccounts accounts=mock(AgentAccounts.class);
    final AgentLeases leases=mock(AgentLeases.class);
    final AgentRoster roster=mock(AgentRoster.class);
    final AgentChatTurns turns=mock(AgentChatTurns.class);
    final Island island=mock(Island.class);
    final JdbcClient db=mock(JdbcClient.class,RETURNS_DEEP_STUBS);
    final AgentConversation conversation=mock(AgentConversation.class);
    final AgentInteractions interactions=mock(AgentInteractions.class);
    final StairsRelayService service=new StairsRelayService(JsonMapper.builder().build());
    final StairsAgentCohorts cohorts=new StairsAgentCohorts(service,accounts,leases,roster,island,db,turns);
    final UUID user=UUID.randomUUID();
    final List<UUID> agents=List.of(UUID.randomUUID(),UUID.randomUUID(),UUID.randomUUID());
    /** A fourth resident far away across the island (no distance limit any more). */
    final UUID far=UUID.randomUUID();
    final List<Island.ConversationResident> residents=new ArrayList<>();
    UUID room;
    PlayerPrincipal principal(UUID id){return new PlayerPrincipal(UUID.randomUUID(),id,"resident");}
    void agent(UUID id,String name,String place,double x){
        when(accounts.isAgent(id)).thenReturn(true);
        when(leases.view(id)).thenReturn(Map.of("active",true,"token",1L));
        when(roster.dutyOf(id)).thenReturn(new AgentRoster.Duty(true,null,"test"));
        residents.add(new Island.ConversationResident(id,id.toString(),name,place,x,x,"executor-"+name));
    }
    @BeforeEach @SuppressWarnings({"unchecked","rawtypes"}) void setup(){
        cohorts.enabled=true;
        cohorts.cohortEnabled=true;
        cohorts.conversation=conversation;cohorts.interactions=interactions;
        when(db.sql(startsWith("SELECT center_x")).query(any(RowMapper.class)).single()).thenReturn(Map.of("x",0d,"z",0d));
        when(db.sql(startsWith("SELECT creator_player_id")).param(anyString()).query(UUID.class).list()).thenReturn(List.of());
        when(island.conversationAllowed(any())).thenReturn(true);
        when(turns.relation(any(),any(),anyBoolean())).thenReturn(new AgentChatTurns.Relation("stranger","polite"));
        residents.add(new Island.ConversationResident(user,"human","human","mini:stairsrelay",0,0,"owner-session"));
        int i=0;for(UUID id:agents)agent(id,"AI"+(++i),"world",i);
        agent(far,"멀리","world",700);
        when(island.conversationResidents()).thenReturn(residents);
        room=(UUID)service.create(principal(user),"cohort",2,null).get("id");
        service.room(room).attach(user,"human-socket",System.currentTimeMillis());
    }
    StairsAgentCohorts.Invite invite(){return new StairsAgentCohorts.Invite(UUID.randomUUID(),agents);}
    StairsAgentCohorts.Invite invite(UUID... ids){return new StairsAgentCohorts.Invite(UUID.randomUUID(),List.of(ids));}
    Map<String,Object> row(List<Map<String,Object>> list,UUID id){return list.stream().filter(r->r.get("playerId").equals(id)).findFirst().orElseThrow();}
    void arrive(UUID id){cohorts.join(principal(id),room,new StairsAgentCohorts.Join(1L,null));service.room(room).attach(id,id.toString(),System.currentTimeMillis());}

    @Test void separateFlagBlocksNewInvitationsEvenWhenConversationInteractionsAreEnabled(){
        cohorts.cohortEnabled=false;
        assertThatThrownBy(()->cohorts.eligible(user,room)).hasMessage("지금은 AI 주민을 부를 수 없어요.");
        assertThatThrownBy(()->cohorts.invite(user,room,invite())).hasMessage("지금은 AI 주민을 부를 수 없어요.");
        assertThatThrownBy(()->cohorts.join(principal(agents.getFirst()),room,new StairsAgentCohorts.Join(1L,null))).hasMessage("지금은 AI 주민을 부를 수 없어요.");
        assertThat(cohorts.invitations(agents.getFirst(),1)).isEmpty();
        assertThat(service.room(room).cohort).isNull();
        assertThat(service.me(user)).isNotNull();
        verify(island,never()).sendToPlayer(any(),any());
    }
    @Test void commonInteractionGateStillAppliesWhenCohortFlagIsEnabled(){
        cohorts.enabled=false;
        assertThatThrownBy(()->cohorts.invite(user,room,invite())).hasMessage("지금은 AI 주민을 부를 수 없어요.");
        assertThat(cohorts.invitations(agents.getFirst(),1)).isEmpty();
        assertThat(service.room(room).cohort).isNull();
    }
    @Test void candidatesAreEveryResidentOnTheIslandNearestFirstWithBusyAndUnavailableReasons(){
        UUID other=UUID.randomUUID(),talking=UUID.randomUUID(),moving=UUID.randomUUID(),inCar=UUID.randomUUID(),home=UUID.randomUUID(),game=UUID.randomUUID(),off=UUID.randomUUID(),blocked=UUID.randomUUID();
        agent(talking,"대화중","world",10);agent(moving,"동행중","world",11);agent(inCar,"차","world",12);agent(home,"집","space:"+UUID.randomUUID(),13);
        agent(game,"게임","mini:duckboat",14);agent(off,"쉬는","world",15);agent(blocked,"차단","world",16);
        when(conversation.talkingWith(talking,user)).thenReturn(other);
        when(db.sql(startsWith("SELECT creator_player_id")).param(moving.toString()).query(UUID.class).list()).thenReturn(List.of(other));
        when(island.conversationVehicle(inCar)).thenReturn(new Island.ConversationVehicle(inCar,"p","c","world",0,0,0,null,null,false,true,false,other,other,List.of()));
        when(roster.dutyOf(off)).thenReturn(new AgentRoster.Duty(false,null,"rest"));
        when(turns.relation(eq(blocked),eq(user),anyBoolean())).thenReturn(new AgentChatTurns.Relation("blocked","none"));
        var list=cohorts.eligible(user,room);
        assertThat(list).extracting(r->r.get("playerId")).as("all residents on the island, nearest to the 63 building first")
                .containsExactly(agents.get(0),agents.get(1),agents.get(2),talking,moving,inCar,home,game,off,blocked,far);
        assertThat(row(list,far)).containsEntry("state","available").containsEntry("distance",990L);
        assertThat(row(list,talking)).containsEntry("state","busy").containsEntry("reason","다른 사람과 이야기하는 중이에요");
        assertThat(row(list,moving)).containsEntry("state","busy").containsEntry("reason","다른 사람과 함께 움직이는 중이에요");
        assertThat(row(list,inCar)).containsEntry("state","busy").containsEntry("reason","다른 사람 차에 타 있어요");
        assertThat(row(list,home)).containsEntry("state","busy").containsEntry("reason","집 안에 있어요");
        assertThat(row(list,game)).containsEntry("state","busy").containsEntry("reason","다른 게임을 하는 중이에요");
        assertThat(row(list,off)).containsEntry("state","unavailable").containsEntry("reason","지금은 쉬는 시간이에요");
        assertThat(row(list,blocked)).containsEntry("state","unavailable").containsEntry("reason","함께할 수 없는 주민이에요");
        assertThatThrownBy(()->cohorts.invite(user,room,invite(agents.get(0),agents.get(1),moving))).hasMessageContaining("동행중: 다른 사람과 함께 움직이는 중이에요");
        assertThatThrownBy(()->cohorts.invite(user,room,invite(agents.get(0),agents.get(1),off))).hasMessageContaining("쉬는: 지금은 쉬는 시간이에요");
        assertThat(service.room(room).cohort).isNull();
    }
    @Test void myConversationPartnerIsSelectableEvenWhileFollowingMeAndIsCalledBackAfterTheGame(){
        UUID partner=agents.getFirst();
        when(conversation.partnerOf(user)).thenReturn(partner);
        when(db.sql(startsWith("SELECT creator_player_id")).param(partner.toString()).query(UUID.class).list()).thenReturn(List.of(user));
        assertThat(row(cohorts.eligible(user,room),partner)).containsEntry("state","available").containsEntry("withMe",true);
        cohorts.invite(user,room,invite());
        verify(interactions).cancelOpen(user,partner);
        verify(interactions,never()).cancelOpen(user,agents.get(1));
        assertThat(cohorts.holds.holder(partner)).isEqualTo(user);
        assertThat(row(cohorts.eligible(user,room),partner)).containsEntry("state","invited");
        for(UUID id:agents)arrive(id);
        var r=service.room(room);r.start(user,System.currentTimeMillis());
        synchronized(r){r.finish(System.currentTimeMillis());}
        for(UUID id:agents)cohorts.leave(id,room,1L);
        assertThat(cohorts.holds.rejoinDue(user,partner)).as("the resident that followed me follows me again").isTrue();
        assertThat(cohorts.holds.rejoinDue(user,agents.get(1))).as("button-only residents go back to their own work").isFalse();
        assertThat(cohorts.holds.holder(agents.get(1))).isNull();
    }
    @Test void residentFarAwayIsInvitedWalksInAndJoinsWithoutADistanceCheck(){
        cohorts.invite(user,room,invite(agents.get(0),agents.get(1),far));
        var r=service.room(room);
        assertThat(cohorts.invitations(far,1)).singleElement().satisfies(i->assertThat(i).containsKeys("roomId","expiresAt","point"));
        long expires=((Number)cohorts.invitations(far,1).getFirst().get("expiresAt")).longValue();
        assertThat(expires-System.currentTimeMillis()).isBetween(StairsRelayMatch.INVITE_WAIT_MS-5_000,StairsRelayMatch.INVITE_WAIT_MS);
        cohorts.report(far,room,new StairsAgentCohorts.Report(1L,"COMING","SUBWAY"));
        assertThat(r.view(user,System.currentTimeMillis(),true).get("cohort").toString()).contains("지하철을 타고 있어요","COMING");
        for(UUID id:List.of(agents.get(0),agents.get(1),far))arrive(id);
        assertThat(r.cohortReady()).isTrue();
        assertThat(r.view(user,System.currentTimeMillis(),true).get("cohort").toString()).contains("ARRIVED").doesNotContain("COMING");
        verify(island,times(3)).sendToPlayer(any(),eq(Map.of("t","agent-stairs-invite","roomId",room.toString())));
    }
    @Test void invitationIsIdempotentAndOneFollowingResidentCanStartWithBotLegs(){
        var request=invite();cohorts.invite(user,room,request);cohorts.invite(user,room,request);
        var r=service.room(room);
        assertThat(r.cohort.agents()).containsOnlyKeys(agents);
        for(UUID id:agents.subList(0,2))arrive(id);
        assertThat(r.cohortReady()).isFalse();
        cohorts.join(principal(agents.get(2)),room,new StairsAgentCohorts.Join(1L,null));
        assertThat(r.cohortReady()).as("HTTP join alone is not socket evidence").isFalse();
        r.attach(agents.get(2),"s",System.currentTimeMillis());
        assertThat(r.cohortReady()).isTrue();
        r.start(user,System.currentTimeMillis());
        assertThat(r.players.values().stream().filter(p->p.leg>=0 && p.agent && !p.bot)).hasSize(3);
        verify(island,times(3)).sendToPlayer(any(),any());
    }
    @Test void oneFollowingResidentStartsOnTheOwnersTeamAndLeavesOtherLegsToBots(){
        UUID partner=agents.getFirst();
        when(conversation.partnerOf(user)).thenReturn(partner);
        cohorts.invite(user,room,invite(partner));
        arrive(partner);
        var r=service.room(room);
        assertThat(r.cohortReady()).isTrue();
        assertThat(r.players.get(partner).team).isEqualTo(r.players.get(user).team);
        r.start(user,System.currentTimeMillis());
        assertThat(r.phase).isEqualTo("countdown");
        assertThat(r.active()).hasSize(2);
    }
    @Test void twoResidentsCanJoinAndWaitForTheHostsStart(){
        cohorts.invite(user,room,invite(agents.get(0),agents.get(1)));
        arrive(agents.get(0));arrive(agents.get(1));
        var r=service.room(room);
        r.tick(System.currentTimeMillis()+60_000);
        assertThat(r.phase).isEqualTo("waiting");
        assertThat(r.cohortReady()).isTrue();
        r.start(user,System.currentTimeMillis());
        assertThat(r.phase).isEqualTo("countdown");
        assertThat(r.active()).hasSize(3);
    }
    @Test void humanGuestCanJoinBeforeOrAfterAnAiInvitationWithinTheFourSeats(){
        var r=service.room(room);UUID guest=UUID.randomUUID();
        service.join(principal(guest),room,1,null);r.attach(guest,"guest-socket",System.currentTimeMillis());
        cohorts.invite(user,room,invite(agents.get(0),agents.get(1)));
        assertThat(r.reservedSlots()).isEqualTo(4);
        assertThat(r.summary()).containsEntry("count",2).containsEntry("reserved",4);
        assertThatThrownBy(()->cohorts.invite(user,room,invite(agents.get(2)))).hasMessage("남은 자리만큼 AI 주민을 불러 주세요.");
        for(UUID id:agents.subList(0,2))arrive(id);
        assertThat(r.cohortReady()).isTrue();
        r.start(user,System.currentTimeMillis());
        assertThat(r.active()).hasSize(4);
    }
    @Test void humanGuestCanJoinAfterTheScriptedCompanionWithoutUsingUpAllSeats(){
        var r=service.room(room);UUID nahyun=UUID.randomUUID(),guest=UUID.randomUUID();
        service.joinScriptedCompanion(user,nahyun,"나현");
        service.join(principal(guest),room,1,null);r.attach(guest,"guest-socket",System.currentTimeMillis());
        assertThat(r.active()).extracting(p->p.id).containsExactlyInAnyOrder(user,nahyun,guest);
        assertThat(r.players.get(nahyun).agent).isTrue();
        assertThat(r.players.get(nahyun).bot).isTrue();
        assertThat(r.reservedSlots()).isEqualTo(3);
        assertThat(r.summary()).containsEntry("count",3).containsEntry("reserved",3);
    }
    @Test void humanGuestCanJoinAfterAiInvitationButCannotTakeAReservedSeat(){
        cohorts.invite(user,room,invite(agents.get(0)));var r=service.room(room);
        UUID guest=UUID.randomUUID(),lastGuest=UUID.randomUUID();
        service.join(principal(guest),room,1,null);r.attach(guest,"guest-socket",System.currentTimeMillis());
        service.join(principal(lastGuest),room,1,null);r.attach(lastGuest,"last-guest-socket",System.currentTimeMillis());
        assertThat(r.reservedSlots()).isEqualTo(4);
        assertThatThrownBy(()->service.join(principal(UUID.randomUUID()),room,1,null)).hasMessage("방이 가득 찼어요");
        arrive(agents.get(0));
        assertThat(r.cohortReady()).isTrue();
        r.start(user,System.currentTimeMillis());
        assertThat(r.active()).hasSize(4);
    }
    @Test void quickJoinUsesOnlyUnreservedSeatsInAnAiInvitationRoom(){
        cohorts.invite(user,room,invite(agents.get(0)));
        UUID guest=UUID.randomUUID();
        service.quick(principal(guest),null);
        assertThat(service.membership.get(guest)).isEqualTo(room);
        cohorts.invite(user,room,invite(agents.get(1)));
        UUID next=UUID.randomUUID();
        service.quick(principal(next),null);
        assertThat(service.membership.get(next)).isNotEqualTo(room);
    }
    @Test void residentNotArrivedInThreeMinutesShowsWhyAndTheReadyResidentsStartWithBotLegs(){
        cohorts.invite(user,room,invite());var r=service.room(room);
        for(UUID id:agents.subList(0,2))arrive(id);
        long late=System.currentTimeMillis()+StairsRelayMatch.INVITE_WAIT_MS+1;
        r.cohort.seat(agents.get(2)).note="지하철을 타고 있어요";
        r.tick(late);
        assertThat(r.cohort.seat(agents.get(2)).failed()).isTrue();
        assertThat(r.cohort.seat(agents.get(2)).reason).isEqualTo("3분 안에 도착하지 못했어요 (지하철을 타고 있어요)");
        assertThat(r.phase).isEqualTo("waiting");assertThat(r.cohortFailure).isNull();
        r.start(user,late);assertThat(r.phase).isEqualTo("countdown");
        assertThat(cohorts.invitations(agents.get(2),1)).isEmpty();
        assertThatThrownBy(()->cohorts.join(principal(agents.get(2)),room,new StairsAgentCohorts.Join(1L,null))).isInstanceOf(RuntimeException.class);
        cohorts.settle();assertThat(cohorts.holds.holder(agents.get(2))).isNull();
    }
    @Test void runnerThatCannotComeReportsTheReasonForThatSeatOnly(){
        cohorts.invite(user,room,invite());var r=service.room(room);
        cohorts.report(agents.getFirst(),room,new StairsAgentCohorts.Report(1L,"FAILED","PATH_FAILED"));
        assertThat(r.cohort.seat(agents.getFirst()).reason).isEqualTo("63빌딩까지 가는 길을 찾지 못했어요");
        assertThat(r.cohortFailure).isNull();
        assertThat(r.view(user,System.currentTimeMillis(),true).get("cohort").toString()).contains("FAILED","63빌딩까지 가는 길을 찾지 못했어요");
        assertThatThrownBy(()->cohorts.report(agents.getFirst(),room,new StairsAgentCohorts.Report(1L,"COMING",null))).as("a released seat no longer reports").isInstanceOf(RuntimeException.class);
    }
    @Test void rejectsDuplicatesNormalPlayersAndOrdinaryJoinBypass(){
        assertThatThrownBy(()->cohorts.invite(user,room,new StairsAgentCohorts.Invite(UUID.randomUUID(),List.of(agents.getFirst(),agents.getFirst(),agents.getLast())))).hasMessageContaining("서로 다른");
        when(accounts.isAgent(agents.getFirst())).thenReturn(false);
        assertThatThrownBy(()->cohorts.invite(user,room,invite(agents.getFirst()))).hasMessage("AI 주민의 접속 상태를 확인하지 못했어요.");
        when(accounts.isAgent(agents.getFirst())).thenReturn(true);cohorts.invite(user,room,invite(agents.getFirst()));
        assertThatThrownBy(()->service.join(principal(agents.getFirst()),room,-1,null)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(()->cohorts.join(principal(UUID.randomUUID()),room,new StairsAgentCohorts.Join(1L,null))).isInstanceOf(RuntimeException.class);
    }
    @Test void residentInvitedByAnotherUserIsBusy(){
        cohorts.invite(user,room,invite());
        UUID second=UUID.randomUUID();
        residents.add(new Island.ConversationResident(second,"h2","h2","mini:stairsrelay",0,0,"second-session"));
        UUID other=(UUID)service.create(principal(second),"second",2,null).get("id");
        assertThat(row(cohorts.eligible(second,other),agents.getFirst())).containsEntry("state","busy").containsEntry("reason","다른 경기에 가는 중이에요");
        assertThat(row(cohorts.eligible(second,other),far)).containsEntry("state","available");
    }
    @Test void staleCommandCannotCancelCurrentReservationButLeaseChangeFailsOnlyThatSeat(){
        cohorts.invite(user,room,invite());var r=service.room(room);UUID id=agents.getFirst();
        assertThatThrownBy(()->cohorts.requireFence(r,id,"0")).isInstanceOf(RuntimeException.class);assertThat(r.cohort.seat(id).failed()).isFalse();
        assertThatThrownBy(()->cohorts.leave(id,room,0L)).isInstanceOf(RuntimeException.class);assertThat(r.cohortFailure).isNull();
        assertThatThrownBy(()->service.userLeave(id,room)).isInstanceOf(RuntimeException.class);assertThat(r.cohortFailure).isNull();
        when(leases.view(id)).thenReturn(Map.of("active",true,"token",2L));
        assertThatThrownBy(()->cohorts.requireFence(r,id,"2")).isInstanceOf(RuntimeException.class);
        assertThat(r.cohort.seat(id).reason).isEqualTo("AI 주민의 접속 상태가 바뀌었어요");
        assertThat(r.cohortFailure).isNull();
    }
    @Test void uninvitedJoinCannotInvalidateSomeoneElsesCohort(){
        cohorts.invite(user,room,invite());var r=service.room(room);
        assertThatThrownBy(()->cohorts.join(principal(user),room,new StairsAgentCohorts.Join(1L,null))).hasMessage("초대된 AI 주민만 참가할 수 있어요.");
        UUID outsider=UUID.randomUUID();
        when(accounts.isAgent(outsider)).thenReturn(true);
        when(leases.view(outsider)).thenReturn(Map.of("active",true,"token",1L));
        when(roster.dutyOf(outsider)).thenReturn(new AgentRoster.Duty(true,null,"test"));
        assertThatThrownBy(()->cohorts.join(principal(outsider),room,new StairsAgentCohorts.Join(1L,null))).hasMessage("초대된 AI 주민만 참가할 수 있어요.");
        assertThat(r.cohortFailure).isNull();
        verify(leases,never()).view(outsider);
        for(UUID id:agents)arrive(id);
        assertThat(r.cohortReady()).isTrue();
    }
    @Test void expiredInvitationAndBlockedRelationAreRejected(){
        when(turns.relation(eq(agents.getFirst()),eq(user),anyBoolean())).thenReturn(new AgentChatTurns.Relation("blocked","none"));
        assertThatThrownBy(()->cohorts.invite(user,room,invite())).hasMessageContaining("함께할 수 없는");
        when(turns.relation(any(),any(),anyBoolean())).thenReturn(new AgentChatTurns.Relation("stranger","polite"));
        cohorts.invite(user,room,invite());var r=service.room(room);var c=r.cohort;
        r.cohort=new StairsRelayMatch.Cohort(c.owner(),c.request(),c.agents(),c.ownerConnection(),0);
        assertThat(cohorts.invitations(agents.getFirst(),1)).isEmpty();
        assertThatThrownBy(()->cohorts.join(principal(agents.getFirst()),room,new StairsAgentCohorts.Join(1L,null))).hasMessageContaining("만료");
    }
    @Test void ownerLeavingClosesTheWaitingRoomAndReleasesEveryone(){
        cohorts.invite(user,room,invite());var r=service.room(room);
        r.leave(user,System.currentTimeMillis());
        assertThat(r.cohortFailure).isEqualTo("초대한 사람이 나갔어요");
        cohorts.settle();
        for(UUID id:agents)assertThat(cohorts.holds.holder(id)).isNull();
    }
    // 2026-11-20 시연: 진행자(관리자) 목록 맨 위에 나현 · 현민 · 종빈 고정, 고르면 서버가 대신 뛰는 선수로 바로 들어옴
    @Test void presentersSeeTheDemoCastPinnedOnTopAndPickingThemSeatsScriptedRunners(){
        UUID nahyun=agents.get(2);
        when(db.sql(contains("c.login_id=?")).param(any()).query(UUID.class).optional()).thenReturn(Optional.of(nahyun));
        UUID satoru=UUID.randomUUID();
        when(db.sql(startsWith("SELECT id FROM players WHERE nickname")).param(any()).query(UUID.class).optional()).thenReturn(Optional.of(satoru));
        var customization=mock(com.ssafy.seoulisland.mvp.CustomizationService.class);
        when(customization.lookOf(satoru)).thenReturn(JsonMapper.builder().build().createObjectNode().put("top","hoodie"));
        cohorts.customization(customization);
        var admins=mock(com.ssafy.seoulisland.admin.AdminGuard.class);when(admins.isActiveAdminPlayer(user)).thenReturn(true);
        cohorts.admins(admins);
        var list=cohorts.eligible(user,room);
        assertThat(list.subList(0,3)).extracting(r->r.get("name")).containsExactly("나현","현민","종빈");
        assertThat(list.subList(0,3)).allSatisfy(r->assertThat(r).containsEntry("state","available").containsEntry("pinned",true));
        assertThat(list.stream().filter(r->nahyun.equals(r.get("playerId")))).as("나현은 맨 위에만").hasSize(1);
        assertThat(list.subList(3,list.size())).extracting(r->r.get("name")).containsExactly("AI1","AI2","멀리");
        UUID hyunmin=com.ssafy.seoulisland.demo.DemoCast.npcId("hyunmin"),jongbin=com.ssafy.seoulisland.demo.DemoCast.npcId("jongbin");
        cohorts.invite(user,room,invite(hyunmin,jongbin));
        var r=service.room(room);
        assertThat(r.players.get(hyunmin).bot).isTrue();assertThat(r.players.get(hyunmin).name).isEqualTo("현민");
        assertThat(r.players.get(hyunmin).look.path("top").asString()).isEqualTo("hoodie");
        assertThat(r.cohort).as("초대 · 걸어오기 없이 바로").isNull();
        assertThat(row(cohorts.eligible(user,room),hyunmin)).containsEntry("state","invited");
        verify(island,never()).sendToPlayer(eq(hyunmin),any());
    }
    @Test void ordinaryHostsDoNotSeeTheDemoCast(){
        assertThat(cohorts.eligible(user,room)).extracting(r->r.get("name")).doesNotContain("현민","종빈");
    }
}
