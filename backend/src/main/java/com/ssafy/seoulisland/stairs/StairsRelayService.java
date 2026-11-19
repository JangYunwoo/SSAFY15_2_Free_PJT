package com.ssafy.seoulisland.stairs;

import java.util.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.web.socket.*;
import com.ssafy.seoulisland.game.room.RoomGame;
import com.ssafy.seoulisland.game.room.RoomHub;
import com.ssafy.seoulisland.game.room.RoomRuntime;
import com.ssafy.seoulisland.game.room.RoomSocketHandler;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 무한의 계단 이어달리기 방 목록 · 참가 · 실시간 연결 (오리배 DuckboatService 와 같은 공통 RoomHub, 여기는 규칙만).
 * 섬 서버(main)에서 돈다 — nginx 의 기존 /api/ · /ws/ 로 들어옴 (미니게임 서버 경로를 새로 열지 않음). 방은 메모리에만.
 */
@com.ssafy.seoulisland.ops.role.ConditionalOnAppRole(com.ssafy.seoulisland.ops.role.AppRole.MAIN)
@Service
public class StairsRelayService implements RoomSocketHandler.Endpoint {
    static final RoomHub.Spec SPEC=new RoomHub.Spec("stairs",50,StairsRelayMatch.ROOM.path("maxRooms").asInt(),java.time.Duration.ofSeconds(StairsRelayMatch.ROOM.path("reconnectSeconds").asLong()),"참가가 끝났어요",true);
    final RoomHub<StairsRelayMatch> hub;
    final Map<UUID,StairsRelayMatch> rooms;
    final Map<UUID,UUID> membership;
    private final StairsRelayResults results;
    private org.springframework.beans.factory.ObjectProvider<StairsAgentCohorts> agentCohorts;
    @Autowired void agentCohorts(org.springframework.beans.factory.ObjectProvider<StairsAgentCohorts> provider){agentCohorts=provider;}
    private void agentFence(StairsRelayMatch room,UUID player,String value){
        if(room.cohort!=null && room.cohort.agents().containsKey(player)){
            if(agentCohorts==null)throw new IllegalArgumentException("AI 주민의 참가 확인이 필요해요");
            agentCohorts.getObject().requireFence(room,player,value);
        }
    }
    @Autowired public StairsRelayService(JsonMapper mapper,StairsRelayResults results){this.results=results;hub=new RoomHub<>(SPEC,new Rules(),mapper);rooms=hub.rooms;membership=hub.membership;}
    /** 보상 없이 (방 · 연결만 보는 테스트용) */
    StairsRelayService(JsonMapper mapper){this(mapper,null);}
    @Autowired(required = false)
    void roomRuntime(RoomRuntime runtime){hub.bind(runtime);}

    StairsRelayMatch room(UUID id){StairsRelayMatch r=hub.room(id);if(r==null)throw new ApiProblem(404,"STAIRS_ROOM_NOT_FOUND","계단 이어달리기 방을 찾을 수 없어요");return r;}
    public List<Map<String,Object>> list(){return rooms.values().stream().filter(r->"waiting".equals(r.summary().get("phase"))).map(StairsRelayMatch::summary).toList();}
    public Map<String,Object> me(UUID id){UUID roomId=membership.get(id);StairsRelayMatch r=roomId==null?null:rooms.get(roomId);if(r==null)return null;synchronized(r){StairsRelayMatch.Player p=r.players.get(id);return p==null||p.left?null:hub.addressed(r.id,r.view(id,System.currentTimeMillis(),true));}}
    /** size: 팀당 2 · 3명 */
    public synchronized Map<String,Object> create(PlayerPrincipal me,String name,int size,JsonNode look){
        Map<String,Object> existing=me(me.playerId());if(existing!=null)return existing;
        hub.requireSlot(()->new ApiProblem(503,"STAIRS_BUSY","계단 이어달리기 방이 많아요. 잠시 뒤 다시 시도해 주세요"));
        String title=name==null||name.isBlank()?me.nickname()+"의 계단 이어달리기":name.strip();StairsRelayMatch.require(title.length()<=30,"방 이름은 30자까지 가능해요");
        long now=System.currentTimeMillis();StairsRelayMatch r=new StairsRelayMatch(title,size,now,new Random());r.join(me.playerId(),me.nickname(),cleanLook(look),0,now);hub.opened(r,me.playerId());return hub.addressed(r.id,r.view(me.playerId(),now,true));
    }
    public synchronized Map<String,Object> join(PlayerPrincipal me,UUID id,int team,JsonNode look){return joinInternal(me,id,team,look,false);}
    synchronized Map<String,Object> joinInvited(PlayerPrincipal me,UUID id,JsonNode look){return joinInternal(me,id,-1,look,true);}
    private Map<String,Object> joinInternal(PlayerPrincipal me,UUID id,int team,JsonNode look,boolean invited){
        UUID current=membership.get(me.playerId());if(id.equals(current)){Map<String,Object> old=me(me.playerId());if(old!=null)return old;}
        hub.requireOpen();StairsRelayMatch.require(me(me.playerId())==null,"참여 중인 방에서 먼저 나와 주세요");StairsRelayMatch r=room(id);long now=System.currentTimeMillis();synchronized(r){
        StairsRelayMatch.require(!invited || r.cohort!=null && r.cohort.agents().containsKey(me.playerId()),"초대한 AI 주민만 참가할 수 있어요");
        StairsRelayMatch.require(invited || r.cohort==null || !r.cohort.agents().containsKey(me.playerId()),"초대한 AI 주민만 참가할 수 있어요");
        StairsRelayMatch.require(invited || r.reservedSlots()<r.capacity,"방이 가득 찼어요");
        int assigned=team;
        if(invited && r.cohort!=null){
            var seat=r.cohort.seat(me.playerId());
            if(seat!=null && seat.withOwner)assigned=r.member(r.cohort.owner()).team;
        }
        r.join(me.playerId(),me.nickname(),cleanLook(look),assigned,now);if(invited)r.players.get(me.playerId()).agent=true;
        }hub.joined(me.playerId(),id);return hub.addressed(r.id,r.view(me.playerId(),now,true));
    }
    /** 빠른 참가: 자리가 남은 대기 방 중 사람이 가장 많은 곳 (같으면 3:3) → 없으면 새 3:3 방. 이미 방에 있으면 그 방. */
    public synchronized Map<String,Object> quick(PlayerPrincipal me,JsonNode look){
        Map<String,Object> existing=me(me.playerId());if(existing!=null)return existing;
        Optional<StairsRelayMatch> open=rooms.values().stream().filter(r->{synchronized(r){return r.phase.equals("waiting")&&r.host!=null&&r.reservedSlots()<r.capacity;}})
            .max(Comparator.<StairsRelayMatch>comparingInt(r->r.active().size()).thenComparingInt(r->r.size));
        if(open.isPresent()){try{return join(me,open.get().id,-1,look);}catch(IllegalArgumentException full){/* 방금 찼으면 새 방 */}}
        return create(me,null,3,look);
    }
    public synchronized void leave(UUID player,UUID id){hub.leave(player,id,"계단 이어달리기 방에서 나갔어요");}
    /** Presentation-only: the companion is a named automatic runner, never a new logged-in player. */
    public synchronized Map<String,Object> joinScriptedCompanion(UUID owner,UUID agent,String name){
        UUID roomId=membership.get(owner);if(roomId==null)throw new ApiProblem(409,"STAIRS_INVALID_REQUEST","63빌딩 대기실에 먼저 들어가 주세요.");
        StairsRelayMatch r=room(roomId);long now=System.currentTimeMillis();
        synchronized(r){
            StairsRelayMatch.require(r.phase.equals("waiting"),"출발 전 대기실에서만 나현을 부를 수 있어요");
            StairsRelayMatch.require(r.cohort==null,"AI 주민 초대 중인 방에는 나현을 따로 부를 수 없어요");
            if(membership.containsKey(agent) && !roomId.equals(membership.get(agent)))throw new ApiProblem(409,"AGENT_BUSY","나현은 다른 경기방에 있어요.");
            r.joinScriptedAgent(agent,name,now);
        }
        return hub.addressed(r.id,r.view(owner,now,true));
    }
    public synchronized void userLeave(UUID player,UUID id){
        var r=rooms.get(id);
        if(r!=null)synchronized(r){
            if(r.cohort!=null && r.cohort.agents().containsKey(player))throw new ApiProblem(409,"STALE_LEASE","AI 주민의 경기 종료를 확인하고 있어요.");
            leave(player,id);return;
        }
        leave(player,id);
    }
    @Override public void attach(UUID id,PlayerPrincipal me,WebSocketSession raw){
        StairsRelayMatch r=room(id);StairsRelayMatch.require(id.equals(membership.get(me.playerId())),"계단 이어달리기 방에 먼저 참가해 주세요");
        synchronized(r){if(r.cohort!=null && r.cohort.agents().containsKey(me.playerId())){
            String fence=raw.getUri()==null?null:org.springframework.web.util.UriComponentsBuilder.fromUri(raw.getUri()).build().getQueryParams().getFirst("fencingToken");
            agentFence(r,me.playerId(),fence);
        }}hub.attach(r,me.playerId(),raw);
    }
    @Override public void detach(String id){hub.detach(id);}
    @Override public void receive(String id,JsonNode message){hub.receive(id,message);}
    /** 20Hz: 봇 · 바통 · 끝 + 상태 내려 주기 + 끝난 · 빈 방 정리 */
    @Scheduled(fixedDelay=50, scheduler = com.ssafy.seoulisland.ops.TickSchedulers.GAME_TICKS)
    public void tick(){hub.tick();}
    static JsonNode cleanLook(JsonNode look){return look!=null&&look.isObject()&&look.toString().length()<12_000?look.deepCopy():null;}

    /** 화면이 보낼 수 있는 건 한 칸(step) · 출발 · 팀 바꾸기 · 나가기뿐 — 층 · 바통 · 승패는 StairsRelayMatch 가 계산 */
    final class Rules implements RoomGame<StairsRelayMatch> {
        @Override public UUID id(StairsRelayMatch r){return r.id;}
        @Override public boolean member(StairsRelayMatch r,UUID player){StairsRelayMatch.Player p=r.players.get(player);return p!=null&&!p.left;}
        @Override public Collection<UUID> players(StairsRelayMatch r){return r.players.keySet();}
        @Override public String attach(StairsRelayMatch r,UUID player,String session,long now){return r.attach(player,session,now);}
        @Override public void detach(StairsRelayMatch r,UUID player,String session,long now){r.detach(player,session,now);}
        @Override public void leave(StairsRelayMatch r,UUID player,long now){r.leave(player,now);}
        /** 봇 이어 달리기 · 대기 중 나가기는 StairsRelayMatch.tick 이 함 */
        @Override public void expired(StairsRelayMatch r,UUID player,long now){}
        @Override public Object welcome(StairsRelayMatch r,UUID player,long now){return Map.of("t","welcome","room",r.view(player,now,true));}
        /** 보낸 사람은 소켓 주인으로만 정함 (메시지 속 id 는 안 믿음) */
        @Override public void onInput(RoomHub.Conn<StairsRelayMatch> c,JsonNode message,long now){
            if(c.room.cohort!=null && c.room.cohort.agents().containsKey(c.player))agentFence(c.room,c.player,message.path("fencingToken").asText());
            switch(message.path("t").asText()){
                case "step" -> c.room.step(c.player,message.path("seq").asLong(-1),now);
                case "start" -> c.room.start(c.player,now);
                case "team" -> c.room.switchTeam(c.player,now);
                case "leave" -> StairsRelayService.this.leave(c.player,c.room.id);
                case "roster" -> hub.event(c,Map.of("t","roster","room",c.room.view(c.player,now,true)));
                default -> {}
            }
        }
        @Override public void tick(StairsRelayMatch r,long now){r.tick(now);}
        /** 끝나면 상태를 내려 주기 전에 보상 (하루 한도로 줄어든 실제 코인이 결과에 들어가도록) */
        @Override public boolean resultPending(StairsRelayMatch r){return results!=null&&!r.settled&&"finished".equals(r.summary().get("phase"));}
        @Override public void result(StairsRelayMatch r){if(results!=null&&!r.settled&&"finished".equals(r.summary().get("phase")))results.settle(r);}
        @Override public Object snapshot(StairsRelayMatch r,UUID player,long now){return Map.of("t","state","room",r.view(player,now,false));}
        @Override public String closeReason(StairsRelayMatch r,long now){return r.cohortFailure!=null?r.cohortFailure:r.host==null||r.phase.equals("finished")&&now-r.finishedAt>60_000||r.phase.equals("waiting")&&now-Math.max(r.created,r.cohortTouched)>600_000?"계단 이어달리기 방이 끝났어요":null;}
    }
}
