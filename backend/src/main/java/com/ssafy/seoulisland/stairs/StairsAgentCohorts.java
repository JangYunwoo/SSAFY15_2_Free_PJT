package com.ssafy.seoulisland.stairs;

import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import com.ssafy.seoulisland.agent.AgentAccounts;
import com.ssafy.seoulisland.agent.AgentLeases;
import com.ssafy.seoulisland.agent.AgentRoster;
import com.ssafy.seoulisland.agent.AgentChatTurns;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;
import tools.jackson.databind.JsonNode;

/** Invitations live in the existing room. Residents still join and play with their own authenticated sockets. */
@Service
@com.ssafy.seoulisland.ops.role.ConditionalOnAppRole(com.ssafy.seoulisland.ops.role.AppRole.MAIN)
public class StairsAgentCohorts {
    final StairsRelayService service;final AgentAccounts accounts;final AgentLeases leases;final AgentRoster roster;final Island island;final JdbcClient db;final AgentChatTurns turns;
    @Value("${app.agents.conversation.interactions-enabled:false}") boolean enabled;
    @Value("${app.agents.stairs-cohort-enabled:false}") boolean cohortEnabled;
    public StairsAgentCohorts(StairsRelayService service,AgentAccounts accounts,AgentLeases leases,AgentRoster roster,Island island,JdbcClient db,AgentChatTurns turns){
        this.service=service;this.accounts=accounts;this.leases=leases;this.roster=roster;this.island=island;this.db=db;this.turns=turns;
    }
    public record Invite(UUID requestId,List<UUID> agents){}
    public record Join(Long fencingToken,JsonNode look){}
    private ApiProblem fail(String code,String message){return new ApiProblem(409,code,message);}
    private void enabled(){if(!enabled || !cohortEnabled)throw fail("INTERACTION_UNAVAILABLE","지금은 AI 주민을 초대할 수 없어요.");}
    private long token(UUID agent){
        var lease=leases.view(agent);
        if(!accounts.isAgent(agent) || lease==null || !Boolean.TRUE.equals(lease.get("active")) || !roster.dutyOf(agent).onDuty())throw fail("STALE_LEASE","현재 실행기를 확인하지 못했어요.");
        return ((Number)lease.get("token")).longValue();
    }
    private Island.ConversationResident resident(UUID id){return island.conversationResidents().stream().filter(r->r.playerId().equals(id)).findFirst().orElseThrow(()->fail("NOT_ON_ISLAND","섬 연결을 확인해 주세요."));}
    private boolean place(String p){return "world".equals(p) || "mini:stairsrelay".equals(p);}
    private Map<String,Object> entrance(){return db.sql("SELECT center_x,center_z FROM story_discoverable_places WHERE place_code='b63'").query((rs,i)->Map.<String,Object>of("x",rs.getDouble(1),"z",rs.getDouble(2))).single();}
    private void near(Island.ConversationResident user,Island.ConversationResident agent){
        if(turns.relation(agent.playerId(),user.playerId(),false).tone().equals("none"))throw fail("CHAT_NOT_ALLOWED","함께할 수 없는 주민이에요.");
        var point=entrance();double x=((Number)point.get("x")).doubleValue(),z=((Number)point.get("z")).doubleValue();
        if(!place(user.place()) || !"world".equals(agent.place()) || Math.hypot(user.x()-x,user.z()-z)>20 || Math.hypot(user.x()-agent.x(),user.z()-agent.z())>12)
            throw fail("AGENT_NOT_NEAR","63빌딩 앞의 가까운 AI 주민을 선택해 주세요.");
        if(!island.conversationAllowed(user.playerId()) || !island.conversationAllowed(agent.playerId()))throw fail("CHAT_NOT_ALLOWED","지금은 함께할 수 없어요.");
        boolean busy=db.sql("SELECT EXISTS(SELECT 1 FROM agent_social_plans WHERE interaction->>'agentId'=? AND (status IN ('PROPOSED','ACCEPTED','MEETING','ACTIVE') OR (status IN ('FAILED','CANCELLED') AND interaction->>'stopped'='false')))").param(agent.playerId().toString()).query(Boolean.class).single();
        if(busy)throw fail("INTERACTION_BUSY","먼저 진행 중인 동행과 정리를 마쳐 주세요.");
    }
    private StairsRelayMatch owned(UUID user,UUID roomId){
        var r=service.room(roomId);
        synchronized(r){if(!user.equals(r.host) || !roomId.equals(service.membership.get(user)))throw fail("NOT_A_MEMBER","내가 만든 대기실에서 초대해 주세요.");}
        return r;
    }
    public List<Map<String,Object>> eligible(UUID user,UUID roomId){
        enabled();var room=owned(user,roomId);synchronized(room){if(!room.phase.equals("waiting") || room.size!=2)throw fail("STAIRS_INVALID_REQUEST","2:2 대기실에서 초대해 주세요.");}
        var u=resident(user);var out=new ArrayList<Map<String,Object>>();
        for(var a:island.conversationResidents())if(accounts.isAgent(a.playerId()))try{
            near(u,a);token(a.playerId());if(service.membership.containsKey(a.playerId()))continue;
            out.add(Map.of("playerId",a.playerId(),"name",a.name()));
        }catch(ApiProblem unavailable){/* unavailable residents cannot be promised a seat */}
        return out.stream().sorted(Comparator.comparing(x->x.get("playerId").toString())).toList();
    }
    public synchronized Map<String,Object> invite(UUID user,UUID roomId,Invite request){
        enabled();if(request==null || request.requestId()==null || request.agents()==null || request.agents().size()!=3 || new HashSet<>(request.agents()).size()!=3 || request.agents().stream().anyMatch(Objects::isNull) || request.agents().contains(user) || accounts.isAgent(user))throw fail("STAIRS_INVALID_REQUEST","서로 다른 AI 주민 세 명을 선택해 주세요.");
        var r=owned(user,roomId);var u=resident(user);Map<UUID,Long> fences=new LinkedHashMap<>();
        synchronized(r){
            if(r.cohort!=null){
                if(r.cohort.request().equals(request.requestId()) && r.cohort.agents().keySet().equals(new HashSet<>(request.agents())))return r.view(user,System.currentTimeMillis(),true);
                throw fail("REQUEST_MISMATCH","이미 모집 중인 경기예요.");
            }
            if(!r.phase.equals("waiting") || r.size!=2 || r.active().size()!=1 || r.member(user).socket==null)throw fail("STAIRS_INVALID_REQUEST","나만 있는 연결된 2:2 대기실에서 초대해 주세요.");
        }
        for(UUID id:request.agents()){
            near(u,resident(id));fences.put(id,token(id));
            if(service.membership.containsKey(id))throw fail("STAIRS_BUSY","이미 경기에 참가한 주민이 있어요.");
            for(var other:service.rooms.values())synchronized(other){if(other.cohort!=null && !other.phase.equals("finished") && other.cohort.agents().containsKey(id))throw fail("STAIRS_BUSY","다른 경기에서 모집 중인 주민이 있어요.");}
        }
        synchronized(r){
            if(!r.phase.equals("waiting") || r.active().size()!=1 || r.cohort!=null)throw fail("STAIRS_BUSY","대기실이 바뀌었어요. 다시 확인해 주세요.");
            r.cohort=new StairsRelayMatch.Cohort(user,request.requestId(),Map.copyOf(fences),u.connection(),System.currentTimeMillis()+45_000);r.fillAt=0;
        }
        for(UUID id:fences.keySet())island.sendToPlayer(id,Map.of("t","agent-stairs-invite","roomId",roomId.toString()));
        synchronized(r){return r.view(user,System.currentTimeMillis(),true);}
    }
    void requireFence(StairsRelayMatch room,UUID agent,String supplied){
        Long expected=room.cohort==null?null:room.cohort.agents().get(agent);
        if(expected==null)throw fail("NOT_INVITED","초대된 AI 주민만 참가할 수 있어요.");
        long current;
        try{current=token(agent);}catch(ApiProblem stale){room.cohortFailure="AI 주민 실행기가 종료됐어요";throw stale;}
        if(current!=expected){room.cohortFailure="AI 주민 실행기가 바뀌었어요";throw fail("STALE_LEASE","현재 실행기의 경기가 아니에요.");}
        if(!Long.toString(current).equals(supplied))throw fail("STALE_LEASE","현재 실행기의 입력이 아니에요.");
    }
    public List<Map<String,Object>> invitations(UUID agent,long fence){
        if(!enabled || !cohortEnabled)return List.of();if(token(agent)!=fence)throw fail("STALE_LEASE","현재 실행기를 확인해 주세요.");
        var out=new ArrayList<Map<String,Object>>();
        for(var r:service.rooms.values())synchronized(r){
            if(r.cohort==null || !r.cohort.agents().containsKey(agent) || !r.phase.equals("waiting"))continue;
            requireFence(r,agent,Long.toString(fence));
            if(System.currentTimeMillis()>r.cohort.deadline())continue;
            var owner=resident(r.cohort.owner());
            if(!owner.connection().equals(r.cohort.ownerConnection()) || r.players.get(r.cohort.owner()).left){r.cohortFailure="초대한 사용자가 이탈했어요";continue;}
            out.add(Map.of("roomId",r.id,"expiresAt",r.cohort.deadline(),"ownerId",r.cohort.owner(),"point",entrance()));
        }
        return out;
    }
    public Map<String,Object> join(PlayerPrincipal me,UUID roomId,Join request){
        enabled();var r=service.room(roomId);
        synchronized(r){
            if(request==null || request.fencingToken()==null || r.cohort==null || !roomId.equals(service.membership.get(me.playerId())) && System.currentTimeMillis()>r.cohort.deadline())throw fail("STAIRS_INVALID_REQUEST","경기 초대가 만료됐어요.");
            requireFence(r,me.playerId(),request.fencingToken().toString());
            if(!roomId.equals(service.membership.get(me.playerId())))near(resident(r.cohort.owner()),resident(me.playerId()));
        }
        return service.joinInvited(me,roomId,request.look());
    }
    public Map<String,Object> state(UUID agent,long fence){
        if(token(agent)!=fence)throw fail("STALE_LEASE","현재 실행기를 확인해 주세요.");
        Map<String,Object> out=new LinkedHashMap<>();out.put("room",service.me(agent));
        out.put("place",island.conversationResidents().stream().filter(r->r.playerId().equals(agent)).map(Island.ConversationResident::place).findFirst().orElse("offline"));return out;
    }
    public void leave(UUID agent,UUID room,Long fence){
        if(fence==null || token(agent)!=fence)throw fail("STALE_LEASE","현재 실행기의 종료 요청이 아니에요.");
        service.leave(agent,room);
    }
}
