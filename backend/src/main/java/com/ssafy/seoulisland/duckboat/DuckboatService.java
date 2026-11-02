package com.ssafy.seoulisland.duckboat;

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

/** 오리배 멀티 방 목록·참가·실시간 연결 (S7: 방 · 소켓 · 보내기 · tick 은 공통 RoomHub, 여기는 규칙만). 방은 메모리에만 — 서버가 다시 뜨면 사라짐. */
@com.ssafy.seoulisland.ops.role.ConditionalOnAppRole(com.ssafy.seoulisland.ops.role.AppRole.ARENA)
@Service
public class DuckboatService implements RoomSocketHandler.Endpoint {
    static final int CAPACITY=DuckboatRace.MAX_BOATS, MAX_ROOMS=DuckboatMatch.ROOM.path("maxRooms").asInt();
    /** 다시 붙기: 경기 중엔 reconnectSeconds 뒤 봇이 이어 달리고 대기 중엔 waitingLeaveSeconds 뒤 나감 — DuckboatMatch.tick 이 한다 (예전 그대로) */
    static final RoomHub.Spec SPEC=new RoomHub.Spec("duckboat",50,MAX_ROOMS,java.time.Duration.ofSeconds(DuckboatMatch.ROOM.path("reconnectSeconds").asLong()),"참가가 끝났어요",true);
    final RoomHub<DuckboatMatch> hub;
    final Map<UUID,DuckboatMatch> rooms;
    final Map<UUID,UUID> membership;
    final Map<String,RoomHub.Conn<DuckboatMatch>> connections;
    private final DuckboatResults results;
    @Autowired public DuckboatService(JsonMapper mapper,DuckboatResults results){this.results=results;hub=new RoomHub<>(SPEC,new Rules(),mapper);rooms=hub.rooms;membership=hub.membership;connections=hub.connections;}
    /** 결과 저장 없이 (방·연결만 보는 테스트용). */
    DuckboatService(JsonMapper mapper){this(mapper,null);}
    @Autowired(required = false)
    void roomRuntime(RoomRuntime runtime){hub.bind(runtime);}

    DuckboatMatch room(UUID id){DuckboatMatch r=hub.room(id);if(r==null)throw new ApiProblem(404,"DUCKBOAT_ROOM_NOT_FOUND","오리배 방을 찾을 수 없어요");return r;}
    public List<Map<String,Object>> list(){return rooms.values().stream().filter(r->"waiting".equals(r.summary().get("phase"))).map(DuckboatMatch::summary).toList();}
    public Map<String,Object> me(UUID id){UUID roomId=membership.get(id);DuckboatMatch r=roomId==null?null:rooms.get(roomId);if(r==null)return null;synchronized(r){DuckboatMatch.Player p=r.players.get(id);return p==null||p.left?null:hub.addressed(r.id,r.view(id,System.currentTimeMillis(),true));}}
    public synchronized Map<String,Object> create(PlayerPrincipal me,String name,JsonNode look){
        Map<String,Object> existing=me(me.playerId());if(existing!=null)return existing;
        hub.requireSlot(()->new ApiProblem(503,"DUCKBOAT_BUSY","오리배 방이 많아요. 잠시 뒤 다시 시도해 주세요"));
        String title=name==null||name.isBlank()?me.nickname()+"의 오리배":name.strip();DuckboatMatch.require(title.length()<=30,"방 이름은 30자까지 가능해요");
        long now=System.currentTimeMillis();DuckboatMatch r=new DuckboatMatch(title,CAPACITY,now,new Random());r.join(me.playerId(),me.nickname(),cleanLook(look),now);hub.opened(r,me.playerId());return hub.addressed(r.id,r.view(me.playerId(),now,true));
    }
    public synchronized Map<String,Object> join(PlayerPrincipal me,UUID id,JsonNode look){
        UUID current=membership.get(me.playerId());if(id.equals(current)){Map<String,Object> old=me(me.playerId());if(old!=null)return old;}
        hub.requireOpen();DuckboatMatch.require(me(me.playerId())==null,"참여 중인 오리배 방에서 먼저 나와 주세요");DuckboatMatch r=room(id);long now=System.currentTimeMillis();r.join(me.playerId(),me.nickname(),cleanLook(look),now);hub.joined(me.playerId(),id);return hub.addressed(r.id,r.view(me.playerId(),now,true));
    }
    /** 같이 하기 빠른 참가: 자리가 남은 대기 방 중 사람이 가장 많은 곳 → 없으면 새 방. 이미 방에 있으면 그 방. */
    public synchronized Map<String,Object> quick(PlayerPrincipal me,JsonNode look){
        Map<String,Object> existing=me(me.playerId());if(existing!=null)return existing;
        Optional<DuckboatMatch> open=rooms.values().stream().filter(r->{synchronized(r){return r.phase.equals("waiting")&&r.host!=null&&r.active().size()<r.capacity;}}).max(Comparator.comparingInt(r->r.active().size()));
        if(open.isPresent()){try{return join(me,open.get().id,look);}catch(IllegalArgumentException full){/* 방금 찼으면 새 방 */}}
        return create(me,null,look);
    }
    public synchronized void leave(UUID player,UUID id){hub.leave(player,id,"오리배 방에서 나갔어요");}
    @Override public void attach(UUID id,PlayerPrincipal me,WebSocketSession raw){
        DuckboatMatch r=room(id);DuckboatMatch.require(id.equals(membership.get(me.playerId())),"오리배 방에 먼저 참가해 주세요");hub.attach(r,me.playerId(),raw);
    }
    @Override public void detach(String id){hub.detach(id);}
    @Override public void receive(String id,JsonNode message){hub.receive(id,message);}
    /** 20Hz: 진행 + 상태 내려 주기 + 끝난·빈 방 정리. */
    @Scheduled(fixedDelay=50, scheduler = com.ssafy.seoulisland.ops.TickSchedulers.GAME_TICKS)
    public void tick(){hub.tick();}
    static JsonNode cleanLook(JsonNode look){return look!=null&&look.isObject()&&look.toString().length()<12_000?look.deepCopy():null;}

    /** 오리배 규칙: 화면이 보낼 수 있는 건 페달·방향·출발·나가기뿐. 배 위치·충돌·순위는 DuckboatMatch 가 계산 */
    final class Rules implements RoomGame<DuckboatMatch> {
        @Override public UUID id(DuckboatMatch r){return r.id;}
        @Override public boolean member(DuckboatMatch r,UUID player){DuckboatMatch.Player p=r.players.get(player);return p!=null&&!p.left;}
        @Override public Collection<UUID> players(DuckboatMatch r){return r.players.keySet();}
        @Override public String attach(DuckboatMatch r,UUID player,String session,long now){return r.attach(player,session,now);}
        @Override public void detach(DuckboatMatch r,UUID player,String session,long now){r.detach(player,session,now);}
        @Override public void leave(DuckboatMatch r,UUID player,long now){r.leave(player,now);}
        /** 봇 이어 달리기 · 대기 중 나가기는 DuckboatMatch.tick 이 함 */
        @Override public void expired(DuckboatMatch r,UUID player,long now){}
        @Override public Object welcome(DuckboatMatch r,UUID player,long now){return Map.of("t","welcome","room",r.view(player,now,true));}
        /** 보낸 사람은 소켓 주인으로만 정함 (메시지 속 id 는 안 믿음). */
        @Override public void onInput(RoomHub.Conn<DuckboatMatch> c,JsonNode message,long now){
            switch(message.path("t").asText()){
                case "tap" -> c.room.tap(c.player,message.path("seq").asLong(-1),message.path("foot").asInt(0),now);
                case "use" -> c.room.use(c.player);
                case "steer" -> c.room.steer(c.player,message.path("dir").asInt(0));
                case "start" -> c.room.start(c.player,now);
                case "leave" -> DuckboatService.this.leave(c.player,c.room.id);
                case "roster" -> hub.event(c,Map.of("t","roster","room",c.room.view(c.player,now,true)));
                default -> {}
            }
        }
        @Override public void tick(DuckboatMatch r,long now){r.tick(now);}
        /** 끝나면 상태를 내려 주기 전에 결과 저장·보상 (한도로 줄어든 실제 코인이 결과에 들어가도록) */
        @Override public boolean resultPending(DuckboatMatch r){return results!=null&&!r.settled&&"finished".equals(r.summary().get("phase"));}
        @Override public void result(DuckboatMatch r){if(results!=null&&!r.settled&&"finished".equals(r.summary().get("phase")))results.settle(r);}
        @Override public Object snapshot(DuckboatMatch r,UUID player,long now){return Map.of("t","state","room",r.view(player,now,false));}
        @Override public String closeReason(DuckboatMatch r,long now){return r.host==null||r.phase.equals("finished")&&now-r.finishedAt>60_000||r.phase.equals("waiting")&&now-r.created>600_000?"오리배 방이 끝났어요":null;}
    }
}
