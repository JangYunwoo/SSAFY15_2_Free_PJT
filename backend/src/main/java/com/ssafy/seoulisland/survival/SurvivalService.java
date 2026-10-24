package com.ssafy.seoulisland.survival;

import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.web.socket.*;
import org.springframework.web.socket.handler.ConcurrentWebSocketSessionDecorator;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Service
public class SurvivalService implements com.ssafy.seoulisland.identity.PlayerDisconnector {
    /** 지표 (S0): tick 지연 · 처리 시간. 테스트에서 직접 만들면 기록 안 함 */
    private com.ssafy.seoulisland.ops.RealtimeMeters.Tick tickMeter = com.ssafy.seoulisland.ops.RealtimeMeters.Tick.NOOP;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void realtimeMeters(com.ssafy.seoulisland.ops.RealtimeMeters meters) {
        this.tickMeter = meters.tick("survival", 50, false);
    }

    record Connection(UUID player,SurvivalMatch room,WebSocketSession socket) {}
    final Map<UUID,SurvivalMatch> rooms=new ConcurrentHashMap<>();
    final Map<UUID,UUID> membership=new ConcurrentHashMap<>();
    final Map<String,Connection> connections=new ConcurrentHashMap<>();
    final Map<String,Long> inputAt=new ConcurrentHashMap<>();
    private final JsonMapper mapper;
    public SurvivalService(JsonMapper mapper){this.mapper=mapper;}
    SurvivalMatch room(UUID id){SurvivalMatch r=rooms.get(id);if(r==null)throw new ApiProblem(404,"SURVIVAL_ROOM_NOT_FOUND","게임방을 찾을 수 없어요");return r;}
    public List<Map<String,Object>> list(){return rooms.values().stream().filter(r->r.phase.equals("waiting")).map(SurvivalMatch::summary).toList();}
    public Map<String,Object> me(UUID player){UUID id=membership.get(player);SurvivalMatch r=id==null?null:rooms.get(id);if(r==null)return null; synchronized(r){SurvivalMatch.Fighter p=r.players.get(player);return p==null||p.left?null:r.view(player,System.currentTimeMillis(),true);}}
    public synchronized Map<String,Object> create(PlayerPrincipal me,String name,Integer capacity,JsonNode art,JsonNode look){
        requireFree(me.playerId());validateArt(art);if(rooms.size()>=40)throw new ApiProblem(503,"SURVIVAL_BUSY","현재 게임방이 많아요. 잠시 뒤 다시 시도해 주세요");
        int count=capacity==null?4:capacity;SurvivalMatch.require(count>=2&&count<=4,"게임방은 2~4명이에요");
        String title=name==null||name.isBlank()?me.nickname()+"의 서바이벌":name.strip();SurvivalMatch.require(title.length()<=30,"방 이름은 30자까지 가능해요");
        SurvivalMatch r=new SurvivalMatch(title,count,System.currentTimeMillis(),new Random());r.join(me.playerId(),me.nickname(),art,cleanLook(look),System.currentTimeMillis());rooms.put(r.id,r);membership.put(me.playerId(),r.id);return r.view(me.playerId(),System.currentTimeMillis(),true);
    }
    public synchronized Map<String,Object> join(PlayerPrincipal me,UUID id,JsonNode art,JsonNode look){
        UUID existing=membership.get(me.playerId());if(existing!=null&&existing.equals(id)){Map<String,Object> old=this.me(me.playerId());if(old!=null)return old;}
        requireFree(me.playerId());validateArt(art);SurvivalMatch r=room(id);r.join(me.playerId(),me.nickname(),art,cleanLook(look),System.currentTimeMillis());membership.put(me.playerId(),id);return r.view(me.playerId(),System.currentTimeMillis(),true);
    }
    private void requireFree(UUID id){Map<String,Object> current=me(id);if(current!=null&&!"finished".equals(current.get("phase")))throw new ApiProblem(409,"SURVIVAL_ALREADY_JOINED","참여 중인 게임방으로 먼저 돌아가 주세요");membership.remove(id);}
    public synchronized void leave(UUID player){leave(player,membership.get(player));}
    public synchronized void leave(UUID player,UUID expectedRoom){if(expectedRoom==null||!membership.remove(player,expectedRoom))return;SurvivalMatch r=rooms.get(expectedRoom);if(r!=null)r.leave(player,System.currentTimeMillis());for(Connection c:connections.values())if(c.player.equals(player)&&c.room==r){connections.remove(c.socket.getId());inputAt.remove(c.socket.getId());close(c.socket,1000,"방에서 나갔어요");}}
    public void attach(UUID id,PlayerPrincipal me,WebSocketSession raw){
        SurvivalMatch r=room(id);SurvivalMatch.require(id.equals(membership.get(me.playerId())),"먼저 게임방에 참가해 주세요");
        WebSocketSession socket=new ConcurrentWebSocketSessionDecorator(raw,2_000,1024*1024);
        synchronized(r){String old=r.member(me.playerId()).socket;r.attach(me.playerId(),raw.getId(),System.currentTimeMillis());if(old!=null){Connection previous=connections.remove(old);if(previous!=null)close(previous.socket,4009,"다른 창에서 접속했어요");}connections.put(raw.getId(),new Connection(me.playerId(),r,socket));}
        send(socket,Map.of("t","welcome","room",r.view(me.playerId(),System.currentTimeMillis(),true)));
    }
    public void detach(String socket){Connection c=connections.remove(socket);inputAt.remove(socket);if(c!=null)c.room.detach(c.player,socket,System.currentTimeMillis());}
    public void receive(String socket,JsonNode m){
        Connection c=connections.get(socket);if(c==null)return;long now=System.currentTimeMillis();
        try{switch(m.path("t").asText()){
            case"input"->{Long last=inputAt.put(socket,now);if(last!=null&&now-last<10)return;c.room.input(c.player,num(m,"x"),num(m,"z"),num(m,"yaw"),num(m,"pitch"),m.path("fire").asBoolean(false),m.path("dash").asBoolean(false),m.path("revive").asBoolean(false),now);}
            case"ready"->c.room.ready(c.player,m.path("ready").asBoolean(false));
            case"start"->c.room.start(c.player,now);
            case"upgrade"->c.room.choose(c.player,m.path("rewardId").asText(),now);
            case"leave"->leave(c.player,c.room.id);
            case"roster"->send(c.socket,Map.of("t","roster","room",c.room.view(c.player,now,true)));
            default->{}
        }}catch(IllegalArgumentException ex){send(c.socket,Map.of("t","denied","message",ex.getMessage()));}
    }
    static double num(JsonNode n,String key){JsonNode v=n.path(key);return v.isNumber()?v.asDouble():0;}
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
        for(SurvivalMatch r:rooms.values()){
            r.tick(now);
            for(Connection c:connections.values())if(c.room==r){
                synchronized(r){SurvivalMatch.Fighter p=r.players.get(c.player);if(p==null||p.left){connections.remove(c.socket.getId());close(c.socket,1000,"참가가 종료됐어요");continue;}}
                send(c.socket,Map.of("t","state","room",r.view(c.player,now,false)));
            }
            synchronized(r){
                membership.entrySet().removeIf(e->e.getValue().equals(r.id)&&(!r.players.containsKey(e.getKey())||r.players.get(e.getKey()).left));
                if((r.phase.equals("finished")&&now-r.finishedAt>60_000)||(r.phase.equals("waiting")&&now-r.created>600_000)||r.players.isEmpty()){
                    rooms.remove(r.id,r);for(UUID player:r.players.keySet())membership.remove(player,r.id);
                    for(Connection c:connections.values())if(c.room==r){connections.remove(c.socket.getId());close(c.socket,1000,"게임방이 종료됐어요");}
                }
            }
        }
    }
    void send(WebSocketSession socket,Object value){try{if(socket.isOpen())socket.sendMessage(new TextMessage(mapper.writeValueAsString(value)));}catch(Exception ex){detach(socket.getId());close(socket,1011,"연결이 끊겼어요");}}
    static void close(WebSocketSession socket,int code,String message){try{socket.close(new CloseStatus(code,message));}catch(Exception ignored){}}
    static JsonNode cleanLook(JsonNode look){return look!=null&&look.isObject()&&look.toString().length()<12_000?look:null;}
    static void validateArt(JsonNode art){
        SurvivalMatch.require(art!=null&&art.isObject()&&art.toString().length()<512_000,"그림 크기가 올바르지 않아요");SurvivalMatch.require(pixels(art.path("pixels"),64*40*4)>=18,"총을 조금 더 크게 그려주세요");
        point(art.path("grip"));point(art.path("muzzle"));SurvivalMatch.require(art.path("muzzle").path("x").asDouble()-art.path("grip").path("x").asDouble()>=(art.path("scope").path("integrated").asBoolean(false)?.04:.12),"총구는 손잡이 오른쪽에 찍어주세요");
        JsonNode s=art.path("scope");if(!s.isMissingNode()&&!s.isNull()){
            SurvivalMatch.require(s.isObject()&&s.path("enabled").isBoolean()&&(s.path("integrated").isMissingNode()||s.path("integrated").isBoolean()),"스코프 정보가 올바르지 않아요");JsonNode p=s.path("pixels");SurvivalMatch.require(p.size()==192*120*4||p.size()==64*40*4,"스코프 그림 크기가 올바르지 않아요");int ink=pixels(p,p.size());SurvivalMatch.require(!s.path("enabled").asBoolean()||ink>0,"스코프를 그려주세요");
            JsonNode body=s.path("bodyPixels");if(!body.isMissingNode()&&!body.isNull()){int bodyInk=pixels(body,64*40*4);SurvivalMatch.require(!s.path("enabled").asBoolean()||bodyInk>=18,"스코프 옆모습을 조금 더 크게 그려주세요");}
            if(s.path("enabled").asBoolean(false)&&s.path("integrated").asBoolean(false)){point(s.path("anchor"));double x=s.path("anchor").path("x").asDouble(),y=s.path("anchor").path("y").asDouble();SurvivalMatch.require(x<1&&y<1&&art.path("pixels").get(((int)(y*40)*64+(int)(x*64))*4+3).asInt()>64,"그린 스코프에 위치를 찍어주세요");}
        }
    }
    static int pixels(JsonNode p,int count){SurvivalMatch.require(p.isArray()&&p.size()==count,"그림 데이터가 올바르지 않아요");int ink=0;for(int i=0;i<count;i++){JsonNode v=p.get(i);SurvivalMatch.require(v.isIntegralNumber()&&v.canConvertToInt()&&v.asInt()>=0&&v.asInt()<=255,"그림 색이 올바르지 않아요");if(i%4==3&&v.asInt()>64)ink++;}return ink;}
    static void point(JsonNode p){SurvivalMatch.require(p.isObject()&&p.path("x").isNumber()&&p.path("y").isNumber(),"그림 위치를 찍어주세요");double x=p.path("x").asDouble(),y=p.path("y").asDouble();SurvivalMatch.require(Double.isFinite(x)&&Double.isFinite(y)&&x>=0&&x<=1&&y>=0&&y<=1,"그림 위치가 올바르지 않아요");}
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
