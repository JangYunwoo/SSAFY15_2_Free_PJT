package com.ssafy.seoulisland.soccer;

import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.stereotype.Service;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.web.socket.*;
import org.springframework.web.socket.handler.ConcurrentWebSocketSessionDecorator;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Service
public class SoccerService implements com.ssafy.seoulisland.identity.PlayerDisconnector {
    /** 지표 (S0): tick 지연 · 처리 시간. 테스트에서 직접 만들면 기록 안 함 */
    private com.ssafy.seoulisland.ops.RealtimeMeters.Tick tickMeter = com.ssafy.seoulisland.ops.RealtimeMeters.Tick.NOOP;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void realtimeMeters(com.ssafy.seoulisland.ops.RealtimeMeters meters) {
        this.tickMeter = meters.tick("soccer", 50, false);
    }

    record Connection(UUID player,SoccerMatch room,WebSocketSession socket) {}
    final Map<UUID,SoccerMatch> rooms=new ConcurrentHashMap<>();
    final Map<UUID,UUID> membership=new ConcurrentHashMap<>();
    final Map<String,Connection> connections=new ConcurrentHashMap<>();
    private final JsonMapper mapper;
    public SoccerService(JsonMapper mapper){this.mapper=mapper;}
    SoccerMatch room(UUID id){SoccerMatch r=rooms.get(id);if(r==null)throw new ApiProblem(404,"SOCCER_ROOM_NOT_FOUND","축구 게임방을 찾을 수 없어요");return r;}
    public List<Map<String,Object>> list(){return rooms.values().stream().filter(r->"waiting".equals(r.summary().get("phase"))).map(SoccerMatch::summary).toList();}
    public Map<String,Object> me(UUID id){UUID roomId=membership.get(id);SoccerMatch r=roomId==null?null:rooms.get(roomId);if(r==null)return null;synchronized(r){SoccerMatch.Player p=r.players.get(id);return p==null||p.left?null:r.view(id,System.currentTimeMillis(),true);}}
    public synchronized Map<String,Object> create(PlayerPrincipal me,String name,Integer capacity,JsonNode look){
        Map<String,Object> existing=me(me.playerId());if(existing!=null)return existing;
        if(rooms.size()>=40)throw new ApiProblem(503,"SOCCER_BUSY","축구 게임방이 많아요. 잠시 뒤 다시 시도해 주세요");
        int n=capacity==null?6:capacity;SoccerMatch.require(n>=2&&n<=6,"축구는 2~6명이 참가할 수 있어요");
        String title=name==null||name.isBlank()?me.nickname()+"의 축구":name.strip();SoccerMatch.require(title.length()<=30,"방 이름은 30자까지 가능해요");
        long now=System.currentTimeMillis();SoccerMatch r=new SoccerMatch(title,n,now,new Random());r.join(me.playerId(),me.nickname(),cleanLook(look),now);rooms.put(r.id,r);membership.put(me.playerId(),r.id);return r.view(me.playerId(),now,true);
    }
    public synchronized Map<String,Object> join(PlayerPrincipal me,UUID id,JsonNode look){
        UUID current=membership.get(me.playerId());if(id.equals(current)){Map<String,Object> old=me(me.playerId());if(old!=null)return old;}
        SoccerMatch.require(me(me.playerId())==null,"참여 중인 축구 게임방에서 먼저 나와 주세요");SoccerMatch r=room(id);long now=System.currentTimeMillis();r.join(me.playerId(),me.nickname(),cleanLook(look),now);membership.put(me.playerId(),id);return r.view(me.playerId(),now,true);
    }
    public synchronized void leave(UUID player,UUID id){if(id==null||!membership.remove(player,id))return;SoccerMatch r=rooms.get(id);if(r!=null)r.leave(player,System.currentTimeMillis());for(Connection c:connections.values())if(c.player.equals(player)&&c.room==r){connections.remove(c.socket.getId());close(c.socket,1000,"게임방에서 나갔어요");}}
    public void attach(UUID id,PlayerPrincipal me,WebSocketSession raw){
        SoccerMatch r=room(id);SoccerMatch.require(id.equals(membership.get(me.playerId())),"게임방에 먼저 참가해 주세요");
        WebSocketSession socket=new ConcurrentWebSocketSessionDecorator(raw,2000,256*1024);
        synchronized(r){String old=r.attach(me.playerId(),raw.getId(),System.currentTimeMillis());if(old!=null){Connection previous=connections.remove(old);if(previous!=null)close(previous.socket,4009,"다른 창에서 접속했어요");}connections.put(raw.getId(),new Connection(me.playerId(),r,socket));}
        send(socket,Map.of("t","welcome","room",r.view(me.playerId(),System.currentTimeMillis(),true)));
    }
    public void detach(String id){Connection c=connections.remove(id);if(c!=null)c.room.detach(c.player,id,System.currentTimeMillis());}
    public void receive(String id,JsonNode message){
        Connection c=connections.get(id);if(c==null)return;long now=System.currentTimeMillis();
        try{switch(message.path("t").asText()){
            case "input" -> c.room.input(c.player,number(message,"x"),number(message,"z"),message.path("sprint").asBoolean(false),message.path("action").asText(""),message.path("seq").asLong(-1),now);
            case "ready" -> c.room.ready(c.player,message.path("ready").asBoolean(false));
            case "team" -> c.room.team(c.player,message.path("team").asText());
            case "start" -> c.room.start(c.player,now);
            case "leave" -> leave(c.player,c.room.id);
            case "roster" -> send(c.socket,Map.of("t","roster","room",c.room.view(c.player,now,true)));
            default -> {}
        }}catch(IllegalArgumentException e){send(c.socket,Map.of("t","denied","message",e.getMessage()));}
    }
    static double number(JsonNode n,String key){return n.path(key).isNumber()?n.path(key).asDouble():0;}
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
        for(SoccerMatch r:rooms.values()){
            r.tick(now);
            for(Connection c:connections.values())if(c.room==r){synchronized(r){SoccerMatch.Player p=r.players.get(c.player);if(p==null||p.left){connections.remove(c.socket.getId());close(c.socket,1000,"참가가 종료됐어요");continue;}}send(c.socket,Map.of("t","state","room",r.view(c.player,now,false)));}
            synchronized(r){
                membership.entrySet().removeIf(e->e.getValue().equals(r.id)&&(!r.players.containsKey(e.getKey())||r.players.get(e.getKey()).left));
                if(r.host==null||r.phase.equals("finished")&&now-r.finishedAt>60_000||r.phase.equals("waiting")&&now-r.created>600_000){
                    rooms.remove(r.id,r);for(UUID player:r.players.keySet())membership.remove(player,r.id);
                    for(Connection c:connections.values())if(c.room==r){connections.remove(c.socket.getId());close(c.socket,1000,"축구 게임방이 종료됐어요");}
                }
            }
        }
    }
    void send(WebSocketSession s,Object value){try{if(s.isOpen())s.sendMessage(new TextMessage(mapper.writeValueAsString(value)));}catch(Exception e){detach(s.getId());close(s,1011,"연결이 끊겼어요");}}
    static void close(WebSocketSession s,int code,String reason){try{s.close(new CloseStatus(code,reason));}catch(Exception ignored){}}
    static JsonNode cleanLook(JsonNode look){return look!=null&&look.isObject()&&look.toString().length()<12_000?look.deepCopy():null;}
    /** 이용 정지: 이 회원의 연결을 모두 끊는다 */
    @Override
    public int disconnect(UUID playerId, String reason, String message) {
        int n = 0;
        for (Connection c : List.copyOf(connections.values())) {
            if (c.player().equals(playerId)) {
                connections.remove(c.socket().getId());
                close(c.socket(), 4403, "banned"); // 닫는 이유는 123바이트 제한이라 짧게
                n++;
            }
        }
        return n;
    }

}
