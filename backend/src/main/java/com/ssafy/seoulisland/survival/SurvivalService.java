package com.ssafy.seoulisland.survival;

import java.util.*;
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

/** 서바이벌 방 (S7: 방 · 소켓 · 보내기 · tick 은 공통 RoomHub, 여기는 규칙 · 그림 검사만). */
@com.ssafy.seoulisland.ops.role.ConditionalOnAppRole(com.ssafy.seoulisland.ops.role.AppRole.ARENA)
@Service
public class SurvivalService implements com.ssafy.seoulisland.identity.PlayerDisconnector, RoomSocketHandler.Endpoint {
    /** 다시 붙기 30초 = SurvivalMatch 의 재접속 시간과 같게 (예전 그대로) */
    static final RoomHub.Spec SPEC=new RoomHub.Spec("survival",50,40,java.time.Duration.ofSeconds(30),"참가가 종료됐어요",true);
    final RoomHub<SurvivalMatch> hub;
    final Map<UUID,SurvivalMatch> rooms;
    final Map<UUID,UUID> membership;
    final Map<String,RoomHub.Conn<SurvivalMatch>> connections;
    private SurvivalResults results;
    @org.springframework.beans.factory.annotation.Autowired
    public SurvivalService(JsonMapper mapper,SurvivalResults results){this(mapper);this.results=results;}
    public SurvivalService(JsonMapper mapper){hub=new RoomHub<>(SPEC,new Rules(),mapper);rooms=hub.rooms;membership=hub.membership;connections=hub.connections;}
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void roomRuntime(RoomRuntime runtime){hub.bind(runtime);}
    SurvivalMatch room(UUID id){SurvivalMatch r=hub.room(id);if(r==null)throw new ApiProblem(404,"SURVIVAL_ROOM_NOT_FOUND","게임방을 찾을 수 없어요");return r;}
    public List<Map<String,Object>> list(){return rooms.values().stream().filter(r->!r.solo&&r.phase.equals("waiting")).map(SurvivalMatch::summary).toList();}
    public Map<String,Object> me(UUID player){UUID id=membership.get(player);SurvivalMatch r=id==null?null:rooms.get(id);if(r==null)return null; synchronized(r){SurvivalMatch.Fighter p=r.players.get(player);return p==null||p.left?null:hub.addressed(r.id,r.view(player,System.currentTimeMillis(),true));}}
    public synchronized Map<String,Object> create(PlayerPrincipal me,String name,Integer capacity,JsonNode art,JsonNode look){
        requireFree(me.playerId());validateArt(art);hub.requireSlot(()->new ApiProblem(503,"SURVIVAL_BUSY","현재 게임방이 많아요. 잠시 뒤 다시 시도해 주세요"));
        int count=capacity==null?6:capacity;SurvivalMatch.require(count>=2&&count<=6,"게임방은 2~6명이에요");
        String title=name==null||name.isBlank()?me.nickname()+"의 서바이벌":name.strip();SurvivalMatch.require(title.length()<=30,"방 이름은 30자까지 가능해요");
        SurvivalMatch r=new SurvivalMatch(title,count,System.currentTimeMillis(),new Random());r.join(me.playerId(),me.nickname(),art,cleanLook(look),System.currentTimeMillis());hub.opened(r,me.playerId());return hub.addressed(r.id,r.view(me.playerId(),System.currentTimeMillis(),true));
    }
    public synchronized Map<String,Object> solo(PlayerPrincipal me,JsonNode art,JsonNode look){
        requireFree(me.playerId());validateArt(art);hub.requireSlot(()->new ApiProblem(503,"SURVIVAL_BUSY","잠시 뒤 다시 시도해 주세요"));
        SurvivalMatch r=new SurvivalMatch(me.nickname()+"의 싱글 생존",1,System.currentTimeMillis(),new Random(),true);
        r.join(me.playerId(),me.nickname(),art,cleanLook(look),System.currentTimeMillis());hub.opened(r,me.playerId());return hub.addressed(r.id,r.view(me.playerId(),System.currentTimeMillis(),true));
    }
    public Object result(UUID player,UUID id){
        SurvivalMatch r=rooms.get(id);
        if(r!=null){synchronized(r){if(!r.players.containsKey(player))throw new ApiProblem(403,"SURVIVAL_NOT_MEMBER","참가한 게임만 확인할 수 있어요");}
            settle(r);
        }
        return results.receipt(id,player);
    }
    void settle(SurvivalMatch r){
        synchronized(r){if(results==null||r.settled||!r.phase.equals("finished")||System.currentTimeMillis()<r.resultRetryAt)return;r.resultRetryAt=System.currentTimeMillis()+5_000;}
        try{results.settle(r);synchronized(r){r.settled=true;}}
        catch(RuntimeException ex){org.slf4j.LoggerFactory.getLogger(SurvivalService.class).warn("survival result save failed room={}",r.id,ex);}
    }
    public synchronized Map<String,Object> join(PlayerPrincipal me,UUID id,JsonNode art,JsonNode look){
        UUID existing=membership.get(me.playerId());if(existing!=null&&existing.equals(id)){Map<String,Object> old=this.me(me.playerId());if(old!=null)return old;}
        hub.requireOpen();requireFree(me.playerId());validateArt(art);SurvivalMatch r=room(id);SurvivalMatch.require(!r.solo,"싱글 방에는 참가할 수 없어요");r.join(me.playerId(),me.nickname(),art,cleanLook(look),System.currentTimeMillis());hub.joined(me.playerId(),id);return hub.addressed(r.id,r.view(me.playerId(),System.currentTimeMillis(),true));
    }
    private void requireFree(UUID id){Map<String,Object> current=me(id);if(current!=null&&!"finished".equals(current.get("phase")))throw new ApiProblem(409,"SURVIVAL_ALREADY_JOINED","참여 중인 게임방으로 먼저 돌아가 주세요");membership.remove(id);}
    public synchronized void leave(UUID player){leave(player,membership.get(player));}
    public synchronized void leave(UUID player,UUID expectedRoom){hub.leave(player,expectedRoom,"방에서 나갔어요");}
    @Override public void attach(UUID id,PlayerPrincipal me,WebSocketSession raw){
        SurvivalMatch r=room(id);SurvivalMatch.require(id.equals(membership.get(me.playerId())),"먼저 게임방에 참가해 주세요");hub.attach(r,me.playerId(),raw);
    }
    @Override public void detach(String socket){hub.detach(socket);}
    @Override public void receive(String socket,JsonNode m){hub.receive(socket,m);}
    static double num(JsonNode n,String key){JsonNode v=n.path(key);return v.isNumber()?v.asDouble():0;}
    @Scheduled(fixedDelay=50, scheduler = com.ssafy.seoulisland.ops.TickSchedulers.GAME_TICKS)
    public void tick(){hub.tick();}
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
        return hub.disconnect(playerId);
    }

    /** 서바이벌 규칙: 화면은 조작 · 준비 · 강화 선택만 보낸다 */
    final class Rules implements RoomGame<SurvivalMatch> {
        @Override public UUID id(SurvivalMatch r){return r.id;}
        @Override public boolean member(SurvivalMatch r,UUID player){SurvivalMatch.Fighter p=r.players.get(player);return p!=null&&!p.left;}
        @Override public Collection<UUID> players(SurvivalMatch r){return r.players.keySet();}
        @Override public String attach(SurvivalMatch r,UUID player,String session,long now){String old=r.member(player).socket;r.attach(player,session,now);return old;}
        @Override public void detach(SurvivalMatch r,UUID player,String session,long now){r.detach(player,session,now);}
        @Override public void leave(SurvivalMatch r,UUID player,long now){r.leave(player,now);}
        @Override public Object welcome(SurvivalMatch r,UUID player,long now){return Map.of("t","welcome","room",r.view(player,now,true));}
        @Override public void onInput(RoomHub.Conn<SurvivalMatch> c,JsonNode m,long now){
            switch(m.path("t").asText()){
                case"input"->{long last=c.inputAt;c.inputAt=now;if(last!=0&&now-last<10)return;c.room.input(c.player,num(m,"x"),num(m,"z"),num(m,"yaw"),num(m,"pitch"),m.path("fire").asBoolean(false),m.path("dash").asBoolean(false),m.path("revive").asBoolean(false),now);}
                case"ready"->c.room.ready(c.player,m.path("ready").asBoolean(false));
                case"start"->c.room.start(c.player,now);
                case"upgrade"->c.room.choose(c.player,m.path("rewardId").asText(),now);
                case"leave"->SurvivalService.this.leave(c.player,c.room.id);
                case"roster"->hub.event(c,Map.of("t","roster","room",c.room.view(c.player,now,true)));
                default->{}
            }
        }
        @Override public void tick(SurvivalMatch r,long now){r.tick(now);}
        @Override public void result(SurvivalMatch r){settle(r);}
        @Override public boolean resultPending(SurvivalMatch r){return results!=null&&!r.settled&&"finished".equals(r.phase)&&System.currentTimeMillis()>=r.resultRetryAt;}
        @Override public Object snapshot(SurvivalMatch r,UUID player,long now){return Map.of("t","state","room",r.view(player,now,false));}
        @Override public String closeReason(SurvivalMatch r,long now){return (r.phase.equals("finished")&&r.settled&&now-r.finishedAt>60_000)||(r.phase.equals("waiting")&&now-r.created>600_000)||r.players.isEmpty()?"게임방이 종료됐어요":null;}
    }
}
