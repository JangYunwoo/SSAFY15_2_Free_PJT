package com.ssafy.seoulisland.duckboat;

import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.web.socket.*;
import org.springframework.web.socket.handler.ConcurrentWebSocketSessionDecorator;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 오리배 멀티 방 목록·참가·실시간 연결 (축구 SoccerService 와 같은 모양). 방은 메모리에만 — 서버가 다시 뜨면 사라짐. */
@Service
public class DuckboatService {
    /** 지표 (S0): tick 지연 · 처리 시간. 테스트에서 직접 만들면 기록 안 함 */
    private com.ssafy.seoulisland.ops.RealtimeMeters.Tick tickMeter = com.ssafy.seoulisland.ops.RealtimeMeters.Tick.NOOP;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void realtimeMeters(com.ssafy.seoulisland.ops.RealtimeMeters meters) {
        this.tickMeter = meters.tick("duckboat", 50, false);
    }

    record Connection(UUID player,DuckboatMatch room,WebSocketSession socket) {}
    final Map<UUID,DuckboatMatch> rooms=new ConcurrentHashMap<>();
    final Map<UUID,UUID> membership=new ConcurrentHashMap<>();
    final Map<String,Connection> connections=new ConcurrentHashMap<>();
    private final JsonMapper mapper; private final DuckboatResults results;
    @Autowired public DuckboatService(JsonMapper mapper,DuckboatResults results){this.mapper=mapper;this.results=results;}
    /** 결과 저장 없이 (방·연결만 보는 테스트용). */
    DuckboatService(JsonMapper mapper){this(mapper,null);}
    static final int CAPACITY=DuckboatRace.MAX_BOATS, MAX_ROOMS=DuckboatMatch.ROOM.path("maxRooms").asInt();

    DuckboatMatch room(UUID id){DuckboatMatch r=rooms.get(id);if(r==null)throw new ApiProblem(404,"DUCKBOAT_ROOM_NOT_FOUND","오리배 방을 찾을 수 없어요");return r;}
    public List<Map<String,Object>> list(){return rooms.values().stream().filter(r->"waiting".equals(r.summary().get("phase"))).map(DuckboatMatch::summary).toList();}
    public Map<String,Object> me(UUID id){UUID roomId=membership.get(id);DuckboatMatch r=roomId==null?null:rooms.get(roomId);if(r==null)return null;synchronized(r){DuckboatMatch.Player p=r.players.get(id);return p==null||p.left?null:r.view(id,System.currentTimeMillis(),true);}}
    public synchronized Map<String,Object> create(PlayerPrincipal me,String name,JsonNode look){
        Map<String,Object> existing=me(me.playerId());if(existing!=null)return existing;
        if(rooms.size()>=MAX_ROOMS)throw new ApiProblem(503,"DUCKBOAT_BUSY","오리배 방이 많아요. 잠시 뒤 다시 시도해 주세요");
        String title=name==null||name.isBlank()?me.nickname()+"의 오리배":name.strip();DuckboatMatch.require(title.length()<=30,"방 이름은 30자까지 가능해요");
        long now=System.currentTimeMillis();DuckboatMatch r=new DuckboatMatch(title,CAPACITY,now,new Random());r.join(me.playerId(),me.nickname(),cleanLook(look),now);rooms.put(r.id,r);membership.put(me.playerId(),r.id);return r.view(me.playerId(),now,true);
    }
    public synchronized Map<String,Object> join(PlayerPrincipal me,UUID id,JsonNode look){
        UUID current=membership.get(me.playerId());if(id.equals(current)){Map<String,Object> old=me(me.playerId());if(old!=null)return old;}
        DuckboatMatch.require(me(me.playerId())==null,"참여 중인 오리배 방에서 먼저 나와 주세요");DuckboatMatch r=room(id);long now=System.currentTimeMillis();r.join(me.playerId(),me.nickname(),cleanLook(look),now);membership.put(me.playerId(),id);return r.view(me.playerId(),now,true);
    }
    /** 같이 하기 빠른 참가: 자리가 남은 대기 방 중 사람이 가장 많은 곳 → 없으면 새 방. 이미 방에 있으면 그 방. */
    public synchronized Map<String,Object> quick(PlayerPrincipal me,JsonNode look){
        Map<String,Object> existing=me(me.playerId());if(existing!=null)return existing;
        Optional<DuckboatMatch> open=rooms.values().stream().filter(r->{synchronized(r){return r.phase.equals("waiting")&&r.host!=null&&r.active().size()<r.capacity;}}).max(Comparator.comparingInt(r->r.active().size()));
        if(open.isPresent()){try{return join(me,open.get().id,look);}catch(IllegalArgumentException full){/* 방금 찼으면 새 방 */}}
        return create(me,null,look);
    }
    public synchronized void leave(UUID player,UUID id){if(id==null||!membership.remove(player,id))return;DuckboatMatch r=rooms.get(id);if(r!=null)r.leave(player,System.currentTimeMillis());for(Connection c:connections.values())if(c.player.equals(player)&&c.room==r){connections.remove(c.socket.getId());close(c.socket,1000,"오리배 방에서 나갔어요");}}
    public void attach(UUID id,PlayerPrincipal me,WebSocketSession raw){
        DuckboatMatch r=room(id);DuckboatMatch.require(id.equals(membership.get(me.playerId())),"오리배 방에 먼저 참가해 주세요");
        WebSocketSession socket=new ConcurrentWebSocketSessionDecorator(raw,2000,256*1024);
        synchronized(r){String old=r.attach(me.playerId(),raw.getId(),System.currentTimeMillis());if(old!=null){Connection previous=connections.remove(old);if(previous!=null)close(previous.socket,4009,"다른 창에서 접속했어요");}connections.put(raw.getId(),new Connection(me.playerId(),r,socket));}
        send(socket,Map.of("t","welcome","room",r.view(me.playerId(),System.currentTimeMillis(),true)));
    }
    public void detach(String id){Connection c=connections.remove(id);if(c!=null)c.room.detach(c.player,id,System.currentTimeMillis());}
    /** 화면이 보낼 수 있는 건 페달·방향·출발·나가기뿐. 보낸 사람은 소켓 주인으로만 정함 (메시지 속 id 는 안 믿음). */
    public void receive(String id,JsonNode message){
        Connection c=connections.get(id);if(c==null)return;long now=System.currentTimeMillis();
        try{switch(message.path("t").asText()){
            case "tap" -> c.room.tap(c.player,message.path("seq").asLong(-1),now);
            case "steer" -> c.room.steer(c.player,message.path("dir").asInt(0));
            case "start" -> c.room.start(c.player,now);
            case "leave" -> leave(c.player,c.room.id);
            case "roster" -> send(c.socket,Map.of("t","roster","room",c.room.view(c.player,now,true)));
            default -> {}
        }}catch(IllegalArgumentException e){send(c.socket,Map.of("t","denied","message",e.getMessage()));}
    }
    /** 20Hz: 진행 + 상태 내려 주기 + 끝난·빈 방 정리. */
    @Scheduled(fixedDelay=50, scheduler = com.ssafy.seoulisland.ops.TickSchedulers.GAME_TICKS)
    public void tick(){
        long started = tickMeter.begin();
        try {
            tickNow();
        } finally {
            tickMeter.end(started);
        }
    }

    private void tickNow() {
        long now=System.currentTimeMillis();
        for(DuckboatMatch r:rooms.values()){
            r.tick(now);
            // 끝나면 상태를 내려 주기 전에 결과 저장·보상 (한도로 줄어든 실제 코인이 결과에 들어가도록)
            if(results!=null&&!r.settled&&"finished".equals(r.summary().get("phase")))results.settle(r);
            for(Connection c:connections.values())if(c.room==r){synchronized(r){DuckboatMatch.Player p=r.players.get(c.player);if(p==null||p.left){connections.remove(c.socket.getId());close(c.socket,1000,"참가가 끝났어요");continue;}}send(c.socket,Map.of("t","state","room",r.view(c.player,now,false)));}
            synchronized(r){
                membership.entrySet().removeIf(e->e.getValue().equals(r.id)&&(!r.players.containsKey(e.getKey())||r.players.get(e.getKey()).left));
                if(r.host==null||r.phase.equals("finished")&&now-r.finishedAt>60_000||r.phase.equals("waiting")&&now-r.created>600_000){
                    rooms.remove(r.id,r);for(UUID player:r.players.keySet())membership.remove(player,r.id);
                    for(Connection c:connections.values())if(c.room==r){connections.remove(c.socket.getId());close(c.socket,1000,"오리배 방이 끝났어요");}
                }
            }
        }
    }
    void send(WebSocketSession s,Object value){try{if(s.isOpen())s.sendMessage(new TextMessage(mapper.writeValueAsString(value)));}catch(Exception e){detach(s.getId());close(s,1011,"연결이 끊겼어요");}}
    static void close(WebSocketSession s,int code,String reason){try{s.close(new CloseStatus(code,reason));}catch(Exception ignored){}}
    static JsonNode cleanLook(JsonNode look){return look!=null&&look.isObject()&&look.toString().length()<12_000?look.deepCopy():null;}
}
