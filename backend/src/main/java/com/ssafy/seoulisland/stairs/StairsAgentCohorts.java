package com.ssafy.seoulisland.stairs;

import java.util.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import com.ssafy.seoulisland.agent.AgentAccounts;
import com.ssafy.seoulisland.agent.AgentConversation;
import com.ssafy.seoulisland.agent.AgentInteractions;
import com.ssafy.seoulisland.agent.AgentLeases;
import com.ssafy.seoulisland.agent.AgentRoster;
import com.ssafy.seoulisland.agent.AgentChatTurns;
import com.ssafy.seoulisland.agent.AgentStairsHolds;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;
import tools.jackson.databind.JsonNode;

/**
 * 63빌딩 2:2 에 AI 주민 세 명 부르기 (4-1). 초대는 이미 있는 방에 붙고, 주민은 자기 인증 소켓으로 직접 참가 · 경기한다.
 *  - 후보: 같은 섬의 AI 주민 모두 (63빌딩에서 가까운 순). 다른 사람과 대화 · 동행 · 차 · 집 · 다른 경기 중이면 "바쁨",
 *    참가 조건을 못 맞추면 그 이유를 보여 준다 (조용히 빼지 않음). 나와 대화 중인 주민은 고를 수 있다.
 *  - 거리 제한 없음: 멀리 있는 주민도 하던 일을 멈추고 63빌딩까지 걸어와 참가한다 (StairsRelayMatch.INVITE_WAIT_MS 안에).
 *  - 못 온 주민은 이유를 남기고, 사람은 그 자리만 다른 주민으로 바꿔 부를 수 있다. 봇으로 채우지 않는다.
 */
@Service
@com.ssafy.seoulisland.ops.role.ConditionalOnAppRole(com.ssafy.seoulisland.ops.role.AppRole.MAIN)
public class StairsAgentCohorts {
    final StairsRelayService service;final AgentAccounts accounts;final AgentLeases leases;final AgentRoster roster;final Island island;final JdbcClient db;final AgentChatTurns turns;
    @Value("${app.agents.conversation.interactions-enabled:false}") boolean enabled;
    @Value("${app.agents.stairs-cohort-enabled:false}") boolean cohortEnabled;
    AgentStairsHolds holds=new AgentStairsHolds();
    AgentConversation conversation;
    AgentInteractions interactions;
    @Autowired(required=false) void holds(AgentStairsHolds value){if(value!=null)holds=value;}
    @Autowired(required=false) void conversation(AgentConversation value){conversation=value;}
    @Autowired(required=false) void interactions(AgentInteractions value){interactions=value;}
    public StairsAgentCohorts(StairsRelayService service,AgentAccounts accounts,AgentLeases leases,AgentRoster roster,Island island,JdbcClient db,AgentChatTurns turns){
        this.service=service;this.accounts=accounts;this.leases=leases;this.roster=roster;this.island=island;this.db=db;this.turns=turns;
    }
    public record Invite(UUID requestId,List<UUID> agents){}
    /** 2026-11-20 시연: 진행자(관리자) 대기실 목록 맨 위에 나현 · 현민 · 종빈 고정 (demo/DemoCast) */
    private com.ssafy.seoulisland.admin.AdminGuard admins;
    @org.springframework.beans.factory.annotation.Autowired(required=false) void admins(com.ssafy.seoulisland.admin.AdminGuard value){admins=value;}
    boolean presenter(UUID user){return admins!=null && admins.isActiveAdminPlayer(user);}
    private com.ssafy.seoulisland.mvp.CustomizationService customization;
    @org.springframework.beans.factory.annotation.Autowired(required=false) void customization(com.ssafy.seoulisland.mvp.CustomizationService value){customization=value;}
    public record Join(Long fencingToken,JsonNode look){}
    /** Runner progress: COMING (with an optional note why it is slow) or FAILED (why it cannot come). */
    public record Report(Long fencingToken,String state,String reason){}
    private ApiProblem fail(String code,String message){return new ApiProblem(409,code,message);}
    private void enabled(){if(!enabled || !cohortEnabled)throw fail("INTERACTION_UNAVAILABLE","지금은 AI 주민을 부를 수 없어요.");}
    private long token(UUID agent){
        var lease=leases.view(agent);
        if(!accounts.isAgent(agent) || lease==null || !Boolean.TRUE.equals(lease.get("active")) || !roster.dutyOf(agent).onDuty())throw fail("STALE_LEASE","AI 주민의 접속 상태를 확인하지 못했어요.");
        return ((Number)lease.get("token")).longValue();
    }
    private Island.ConversationResident resident(UUID id){return island.conversationResidents().stream().filter(r->r.playerId().equals(id)).findFirst().orElseThrow(()->fail("NOT_ON_ISLAND","섬 연결을 확인해 주세요."));}
    private Map<String,Object> entrance(){return db.sql("SELECT center_x,center_z FROM story_discoverable_places WHERE place_code='b63'").query((rs,i)->Map.<String,Object>of("x",rs.getDouble(1),"z",rs.getDouble(2))).single();}

    /** One resident as the owner sees it: available / busy / unavailable / invited, with the reason. */
    record Candidate(UUID playerId,String name,double distance,String state,String reason,boolean withMe){
        Map<String,Object> view(){
            Map<String,Object> out=new LinkedHashMap<>();out.put("playerId",playerId);out.put("name",name);out.put("distance",Math.round(distance));
            out.put("state",state);out.put("reason",reason);out.put("withMe",withMe);return out;
        }
        boolean available(){return "available".equals(state);}
    }
    /**
     * Whether the owner may invite this resident now. Order: who else has it (busy), then rules it cannot meet (unavailable).
     * "Busy" follows bundle 2 (the first caller keeps the resident); the owner's own conversation partner is not busy.
     */
    Candidate candidate(UUID owner,Island.ConversationResident a,double ex,double ez,UUID partner){
        UUID id=a.playerId();boolean withMe=id.equals(partner);
        double distance=Math.hypot(a.x()-ex,a.z()-ez);
        java.util.function.BiFunction<String,String,Candidate> as=(state,reason)->new Candidate(id,a.name(),distance,state,reason,withMe);
        UUID holder=holds.holder(id);
        if(owner.equals(holder))return as.apply("invited","이미 부른 주민이에요");
        if(holder!=null)return as.apply("busy","다른 경기에 가는 중이에요");
        if(service.membership.containsKey(id))return as.apply("busy","다른 경기방에 있어요");
        for(var other:service.rooms.values())synchronized(other){
            if(other.cohort!=null && !other.phase.equals("finished") && other.cohort.agents().containsKey(id))return as.apply("busy","다른 경기에 가는 중이에요");
        }
        if(!withMe && conversation!=null && conversation.talkingWith(id,owner)!=null)return as.apply("busy","다른 사람과 이야기하는 중이에요");
        List<UUID> plans=db.sql("SELECT creator_player_id FROM agent_social_plans WHERE interaction->>'agentId'=? AND (status IN ('PROPOSED','ACCEPTED','MEETING','ACTIVE') OR (status IN ('FAILED','CANCELLED') AND interaction->>'stopped'='false'))")
                .param(id.toString()).query(UUID.class).list();
        if(plans.stream().anyMatch(user->!user.equals(owner)))return as.apply("busy","다른 사람과 함께 움직이는 중이에요");
        var vehicle=island.conversationVehicle(id);
        if(vehicle!=null && vehicle.driver()!=null && !vehicle.driver().equals(owner))return as.apply("busy","다른 사람 차에 타 있어요");
        if(vehicle!=null && vehicle.riders()!=null && vehicle.riders().stream().anyMatch(r->!r.equals(owner)))return as.apply("busy","다른 사람을 차에 태우고 있어요");
        if(a.place().startsWith("space:"))return as.apply("busy","집 안에 있어요");
        if(a.place().startsWith("mini:"))return as.apply("busy","다른 게임을 하는 중이에요");
        try{token(id);}catch(ApiProblem off){return as.apply("unavailable","지금은 쉬는 시간이에요");}
        if(turns.relation(id,owner,false).tone().equals("none"))return as.apply("unavailable","함께할 수 없는 주민이에요");
        if(!island.conversationAllowed(id))return as.apply("unavailable","지금은 함께할 수 없어요");
        return as.apply("available",null);
    }
    private StairsRelayMatch owned(UUID user,UUID roomId){
        var r=service.room(roomId);
        synchronized(r){if(!user.equals(r.host) || !roomId.equals(service.membership.get(user)))throw fail("NOT_A_MEMBER","내가 만든 대기실에서 불러 주세요.");}
        return r;
    }
    private void requireOwner(Island.ConversationResident u){
        if(!"world".equals(u.place()) && !"mini:stairsrelay".equals(u.place()))throw fail("STAIRS_INVALID_REQUEST","63빌딩 경기방에서 불러 주세요.");
        if(!island.conversationAllowed(u.playerId()))throw fail("CHAT_NOT_ALLOWED","지금은 함께할 수 없어요.");
    }
    /** Every AI resident on the island, nearest to the 63 building first, each with whether it can come and why not. */
    public List<Map<String,Object>> eligible(UUID user,UUID roomId){
        enabled();var room=owned(user,roomId);synchronized(room){if(!room.phase.equals("waiting") || room.size!=2)throw fail("STAIRS_INVALID_REQUEST","2:2 대기실에서 불러 주세요.");}
        var u=resident(user);requireOwner(u);
        var point=entrance();double ex=((Number)point.get("x")).doubleValue(),ez=((Number)point.get("z")).doubleValue();
        UUID partner=conversation==null?null:conversation.partnerOf(user);
        var all=island.conversationResidents();
        Set<UUID> agents=new HashSet<>();for(var a:all)if(!a.playerId().equals(user) && accounts.isAgent(a.playerId()))agents.add(a.playerId());
        List<Map<String,Object>> out=new ArrayList<>();
        if(presenter(user)){
            // 시연: 나현 · 현민 · 종빈을 맨 위에 (고르면 서버가 대신 뛰는 선수로 바로 들어옴). 나현은 아래 목록에서 뺀다
            var cast=com.ssafy.seoulisland.demo.DemoCast.members(db);
            synchronized(room){for(var m:cast)out.add(com.ssafy.seoulisland.demo.DemoCast.pinnedRow(m,room.arrived(m.id())));}
            for(var m:cast)agents.remove(m.id());
        }
        all.stream().filter(a->agents.contains(a.playerId())).map(a->candidate(user,a,ex,ez,partner))
                .sorted(Comparator.comparingDouble(Candidate::distance).thenComparing(c->c.playerId().toString())).map(Candidate::view).forEach(out::add);
        return out;
    }
    /**
     * Invite one to three residents. A companion alone is enough for the owner to play together;
     * the relay's normal bot runners take any remaining legs.
     * Each one stops what it is doing and walks to the 63 building within StairsRelayMatch.INVITE_WAIT_MS.
     */
    public synchronized Map<String,Object> invite(UUID user,UUID roomId,Invite request){
        enabled();
        if(request!=null && request.agents()!=null && presenter(user)){
            // 시연 고정 3인: 초대 · 걸어오기 없이 서버가 대신 뛰는 선수로 바로 들어온다 (기록 · 보상 없음). 나머지는 아래 원래 초대로
            var cast=com.ssafy.seoulisland.demo.DemoCast.members(db);
            List<UUID> pinned=request.agents().stream().filter(id->id!=null && com.ssafy.seoulisland.demo.DemoCast.find(cast,id).isPresent()).toList();
            if(!pinned.isEmpty()){
                var r=owned(user,roomId);long now=System.currentTimeMillis();
                synchronized(r){
                    if(!r.phase.equals("waiting") || r.size!=2)throw fail("STAIRS_INVALID_REQUEST","2:2 대기실에서 불러 주세요.");
                    for(UUID id:pinned){
                        var m=com.ssafy.seoulisland.demo.DemoCast.find(cast,id).orElseThrow();
                        if(service.membership.containsKey(id) && !roomId.equals(service.membership.get(id)))throw fail("AGENT_BUSY",m.name()+": 다른 경기방에 있어요");
                        r.joinScriptedAgent(id,m.name(),com.ssafy.seoulisland.demo.DemoCast.look(db,customization,m),now);
                    }
                    r.rosterVersion++;r.eventId++;
                }
                List<UUID> rest=request.agents().stream().filter(id->!pinned.contains(id)).toList();
                if(rest.isEmpty())synchronized(r){return r.view(user,System.currentTimeMillis(),true);}
                request=new Invite(request.requestId(),rest);
            }
        }if(request==null || request.requestId()==null || request.agents()==null || request.agents().isEmpty() || request.agents().size()>3 || request.agents().stream().anyMatch(Objects::isNull) || new HashSet<>(request.agents()).size()!=request.agents().size() || request.agents().contains(user) || accounts.isAgent(user))throw fail("STAIRS_INVALID_REQUEST","서로 다른 AI 주민을 골라 주세요.");
        var r=owned(user,roomId);var u=resident(user);requireOwner(u);
        synchronized(r){
            if(r.cohort!=null && r.cohort.request().equals(request.requestId()) && r.cohort.seats.keySet().containsAll(request.agents()))return r.view(user,System.currentTimeMillis(),true);
            if(!r.phase.equals("waiting") || r.size!=2 || r.member(user).socket==null)throw fail("STAIRS_INVALID_REQUEST","연결된 2:2 대기실에서 불러 주세요.");
            int open=r.cohort==null?0:r.cohort.agents().size();
            if(r.cohort!=null && request.agents().stream().anyMatch(r.cohort.agents()::containsKey))throw fail("STAIRS_INVALID_REQUEST","이미 부른 주민이에요.");
            if(open+request.agents().size()>3)throw fail("STAIRS_INVALID_REQUEST","AI 주민은 최대 세 명까지 부를 수 있어요.");
            if(r.reservedSlots()+request.agents().size()>r.capacity)throw fail("STAIRS_INVALID_REQUEST","남은 자리만큼 AI 주민을 불러 주세요.");
        }
        var point=entrance();double ex=((Number)point.get("x")).doubleValue(),ez=((Number)point.get("z")).doubleValue();
        UUID partner=conversation==null?null:conversation.partnerOf(user);
        Map<UUID,Long> fences=new LinkedHashMap<>();Map<UUID,String> names=new HashMap<>();
        for(UUID id:request.agents()){
            if(!accounts.isAgent(id))throw fail("STALE_LEASE","AI 주민의 접속 상태를 확인하지 못했어요.");
            var a=resident(id);var c=candidate(user,a,ex,ez,partner);
            if(!c.available())throw fail("busy".equals(c.state())?"AGENT_BUSY":"AGENT_UNAVAILABLE",a.name()+": "+c.reason());
            fences.put(id,token(id));names.put(id,a.name());
        }
        long now=System.currentTimeMillis();
        synchronized(r){
            if(!r.phase.equals("waiting") || r.cohortFailure!=null || r.cohort!=null && r.cohort.agents().size()+fences.size()>3 || r.reservedSlots()+fences.size()>r.capacity)throw fail("STAIRS_BUSY","대기실이 바뀌었어요. 다시 확인해 주세요.");
            if(r.cohort==null)r.cohort=new StairsRelayMatch.Cohort(user,request.requestId(),u.connection());
            r.cohort.request=request.requestId();
            // A replaced seat's resident leaves the list; the new one takes its place.
            r.cohort.seats.values().removeIf(StairsRelayMatch.Seat::failed);
            for(var e:fences.entrySet())r.cohort.seats.put(e.getKey(),new StairsRelayMatch.Seat(e.getKey(),names.get(e.getKey()),e.getValue(),now+StairsRelayMatch.INVITE_WAIT_MS,e.getKey().equals(partner)));
            r.cohortTouched=now;r.rosterVersion++;r.eventId++;
        }
        for(UUID id:fences.keySet()){
            holds.hold(id,user,roomId,id.equals(partner));
            // My own call / follow with this resident ends here; it walks to the game instead (and is called back after it).
            if(id.equals(partner) && interactions!=null)try{interactions.cancelOpen(user,id);}catch(RuntimeException ignored){/* the runner still drops it for the game */}
            island.sendToPlayer(id,Map.of("t","agent-stairs-invite","roomId",roomId.toString()));
        }
        synchronized(r){return r.view(user,System.currentTimeMillis(),true);}
    }
    void requireFence(StairsRelayMatch room,UUID agent,String supplied){
        Long expected=room.cohort==null?null:room.cohort.agents().get(agent);
        if(expected==null)throw fail("NOT_INVITED","초대된 AI 주민만 참가할 수 있어요.");
        long current;
        try{current=token(agent);}catch(ApiProblem stale){lost(room,agent,"AI 주민의 연결이 끊겼어요");throw stale;}
        if(current!=expected){lost(room,agent,"AI 주민의 접속 상태가 바뀌었어요");throw fail("STALE_LEASE","현재 접속의 경기가 아니에요.");}
        if(!Long.toString(current).equals(supplied))throw fail("STALE_LEASE","현재 접속의 입력이 아니에요.");
    }
    /** Waiting: only that seat fails (pick another resident). During the game the room closes (no bot fill). */
    private void lost(StairsRelayMatch room,UUID agent,String reason){
        synchronized(room){if(room.phase.equals("waiting"))room.failSeat(agent,reason);else if(!room.phase.equals("finished"))room.cohortFailure=reason;}
    }
    public List<Map<String,Object>> invitations(UUID agent,long fence){
        if(!enabled || !cohortEnabled)return List.of();if(token(agent)!=fence)throw fail("STALE_LEASE","AI 주민의 접속 상태를 확인해 주세요.");
        var out=new ArrayList<Map<String,Object>>();
        for(var r:service.rooms.values())synchronized(r){
            if(r.cohort==null || !r.cohort.agents().containsKey(agent) || !r.phase.equals("waiting") || r.cohortFailure!=null || r.arrived(agent))continue;
            requireFence(r,agent,Long.toString(fence));
            if(System.currentTimeMillis()>r.cohort.deadline(agent))continue;
            var owner=resident(r.cohort.owner());
            if(!owner.connection().equals(r.cohort.ownerConnection()) || r.players.get(r.cohort.owner()).left){r.cohortFailure="초대한 사람이 나갔어요";continue;}
            out.add(Map.of("roomId",r.id,"expiresAt",r.cohort.deadline(agent),"ownerId",r.cohort.owner(),"point",entrance()));
        }
        return out;
    }
    /** The resident reports it is on its way (and why it is slow) or why it cannot come; the owner sees it on the room screen. */
    public Map<String,Object> report(UUID agent,UUID roomId,Report request){
        enabled();if(request==null || request.fencingToken()==null || request.state()==null)throw fail("STAIRS_INVALID_REQUEST","상태가 필요해요.");
        var r=service.room(roomId);
        synchronized(r){
            requireFence(r,agent,request.fencingToken().toString());
            var seat=r.cohort.seat(agent);
            if("FAILED".equals(request.state()))r.failSeat(agent,reason(request.reason()));
            else if("COMING".equals(request.state())){seat.note=note(request.reason());r.rosterVersion++;r.eventId++;}
            else throw fail("STAIRS_INVALID_REQUEST","알 수 없는 상태예요.");
        }
        settle();
        return Map.of("ok",true);
    }
    static String reason(String code){
        return switch(code==null?"":code){
            case "PATH_FAILED","TRAVEL_FAILED" -> "63빌딩까지 가는 길을 찾지 못했어요";
            case "TIMEOUT" -> "3분 안에 도착하지 못했어요";
            case "BUSY" -> "하던 일을 멈추지 못했어요";
            case "JOIN_FAILED" -> "경기방에 들어가지 못했어요";
            case "OTHER_GAME" -> "다른 경기를 하는 중이에요";
            case "CLEANUP" -> "앞 일을 정리하는 중이에요";
            default -> "오지 못했어요";
        };
    }
    static String note(String code){
        return switch(code==null?"":code){
            case "SUBWAY" -> "지하철을 타고 있어요";
            case "INSIDE" -> "건물 안에서 나오는 중이에요";
            case "FINISHING" -> "하던 일을 마무리하는 중이에요";
            default -> null;
        };
    }
    /** No distance check: a resident that walked in from far away is welcome. Only the invitation (seat, lease, 3 minutes) counts. */
    public Map<String,Object> join(PlayerPrincipal me,UUID roomId,Join request){
        enabled();var r=service.room(roomId);
        synchronized(r){
            boolean inside=roomId.equals(service.membership.get(me.playerId()));
            if(request==null || request.fencingToken()==null || r.cohort==null || !inside && (r.cohortFailure!=null || r.cohort.seat(me.playerId())!=null && System.currentTimeMillis()>r.cohort.deadline(me.playerId())))throw fail("STAIRS_INVALID_REQUEST","경기 초대가 만료됐어요.");
            requireFence(r,me.playerId(),request.fencingToken().toString());
        }
        return service.joinInvited(me,roomId,request.look());
    }
    public Map<String,Object> state(UUID agent,long fence){
        if(token(agent)!=fence)throw fail("STALE_LEASE","AI 주민의 접속 상태를 확인해 주세요.");
        Map<String,Object> out=new LinkedHashMap<>();out.put("room",service.me(agent));
        out.put("place",island.conversationResidents().stream().filter(r->r.playerId().equals(agent)).map(Island.ConversationResident::place).findFirst().orElse("offline"));return out;
    }
    public void leave(UUID agent,UUID room,Long fence){
        if(fence==null || token(agent)!=fence)throw fail("STALE_LEASE","현재 접속의 종료 요청이 아니에요.");
        service.leave(agent,room);
        settle();
    }
    /** Holds end with the game, a failed seat or a closed room; a resident that was with the owner is then called back to them. */
    @Scheduled(fixedDelay=2000)
    public void settle(){
        for(UUID agent:holds.held()){
            UUID roomId=holds.room(agent);var r=roomId==null?null:service.rooms.get(roomId);
            boolean over;
            if(r==null)over=true;
            else synchronized(r){
                var seat=r.cohort==null?null:r.cohort.seat(agent);
                over=seat==null || seat.failed() || r.cohortFailure!=null || r.phase.equals("finished") && !r.arrived(agent);
            }
            if(over)holds.release(agent);
        }
    }
}
