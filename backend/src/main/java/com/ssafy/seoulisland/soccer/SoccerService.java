package com.ssafy.seoulisland.soccer;

import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.web.socket.*;
import com.ssafy.seoulisland.game.room.RoomChat;
import com.ssafy.seoulisland.game.room.RoomChatModeration;
import com.ssafy.seoulisland.game.room.RoomGame;
import com.ssafy.seoulisland.game.room.RoomHub;
import com.ssafy.seoulisland.game.room.RoomRuntime;
import com.ssafy.seoulisland.game.room.RoomSocketHandler;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.agent.AgentInteractions;
import com.ssafy.seoulisland.island.ChatSpamGuard;
import com.ssafy.seoulisland.mvp.ApiProblem;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 축구 방 (S7: 방 · 소켓 · 보내기 · tick 은 공통 RoomHub, 여기는 규칙만). */
@com.ssafy.seoulisland.ops.role.ConditionalOnAppRole(com.ssafy.seoulisland.ops.role.AppRole.ARENA)
@Service
public class SoccerService implements com.ssafy.seoulisland.identity.PlayerDisconnector, RoomSocketHandler.Endpoint {
    /** 다시 붙기 30초 = SoccerMatch.tick 의 나가기 시간과 같게 (예전 그대로) */
    static final RoomHub.Spec SPEC=new RoomHub.Spec("soccer",50,40,java.time.Duration.ofSeconds(30),"참가가 종료됐어요",true);
    final RoomHub<SoccerMatch> hub;
    final Map<UUID,SoccerMatch> rooms;
    final Map<UUID,UUID> membership;
    final Map<String,RoomHub.Conn<SoccerMatch>> connections;
    /** 경기 결과 · 공통 경험치 (없으면 건너뜀) */
    private SoccerResults results;
    private AgentInteractions interactions;
    @org.springframework.beans.factory.annotation.Autowired(required=false) void soccerResults(SoccerResults results){this.results=results;}
    @org.springframework.beans.factory.annotation.Autowired(required=false) void interactions(AgentInteractions interactions){this.interactions=interactions;}
    /** 방 채팅 거르기 · 기록 (스프링 없이 만든 테스트는 금칙어만 가림) */
    private RoomChatModeration chatModeration=new RoomChatModeration();
    @org.springframework.beans.factory.annotation.Autowired(required=false) void chatModeration(RoomChatModeration moderation){this.chatModeration=moderation;}
    /** 도배 기준은 배틀로얄 방 채팅과 같게 (같은 말 5번째 · 10초에 10개) */
    private final ChatSpamGuard chatSpam=ChatSpamGuard.battleDefaults();
    public SoccerService(JsonMapper mapper){hub=new RoomHub<>(SPEC,new Rules(),mapper);rooms=hub.rooms;membership=hub.membership;connections=hub.connections;}
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void roomRuntime(RoomRuntime runtime){hub.bind(runtime);}

    SoccerMatch room(UUID id){SoccerMatch r=hub.room(id);if(r==null)throw new ApiProblem(404,"SOCCER_ROOM_NOT_FOUND","축구 게임방을 찾을 수 없어요");return r;}
    public List<Map<String,Object>> list(){return rooms.values().stream().filter(r->"waiting".equals(r.summary().get("phase"))).map(SoccerMatch::summary).toList();}
    public Map<String,Object> me(UUID id){UUID roomId=membership.get(id);SoccerMatch r=roomId==null?null:rooms.get(roomId);if(r==null)return null;synchronized(r){SoccerMatch.Player p=r.players.get(id);return p==null||p.left?null:hub.addressed(r.id,r.view(id,System.currentTimeMillis(),true));}}
    public synchronized Map<String,Object> create(PlayerPrincipal me,String name,Integer capacity,JsonNode look){
        Map<String,Object> existing=me(me.playerId());if(existing!=null)return existing;
        hub.requireSlot(()->new ApiProblem(503,"SOCCER_BUSY","축구 게임방이 많아요. 잠시 뒤 다시 시도해 주세요"));
        int n=capacity==null?6:capacity;SoccerMatch.require(n>=2&&n<=6,"축구는 2~6명이 참가할 수 있어요");
        String title=name==null||name.isBlank()?me.nickname()+"의 축구":name.strip();SoccerMatch.require(title.length()<=30,"방 이름은 30자까지 가능해요");
        long now=System.currentTimeMillis();SoccerMatch r=new SoccerMatch(title,n,now,new Random());r.join(me.playerId(),me.nickname(),cleanLook(look),now);
        AgentInteractions.FollowingAgent companion=interactions==null?null:interactions.following(me.playerId());if(companion!=null)r.companion(companion.id(),companion.name());
        hub.opened(r,me.playerId());return hub.addressed(r.id,r.view(me.playerId(),now,true));
    }
    public synchronized Map<String,Object> join(PlayerPrincipal me,UUID id,JsonNode look){
        UUID current=membership.get(me.playerId());if(id.equals(current)){Map<String,Object> old=me(me.playerId());if(old!=null)return old;}
        hub.requireOpen();SoccerMatch.require(me(me.playerId())==null,"참여 중인 축구 게임방에서 먼저 나와 주세요");SoccerMatch r=room(id);long now=System.currentTimeMillis();r.join(me.playerId(),me.nickname(),cleanLook(look),now);hub.joined(me.playerId(),id);return hub.addressed(r.id,r.view(me.playerId(),now,true));
    }
    public synchronized void leave(UUID player,UUID id){hub.leave(player,id,"게임방에서 나갔어요");}
    @Override public void attach(UUID id,PlayerPrincipal me,WebSocketSession raw){
        SoccerMatch r=room(id);SoccerMatch.require(id.equals(membership.get(me.playerId())),"게임방에 먼저 참가해 주세요");hub.attach(r,me.playerId(),raw);
    }
    @Override public void detach(String id){hub.detach(id);}
    @Override public void receive(String id,JsonNode message){hub.receive(id,message);}
    /**
     * 방 채팅: 같은 방에 붙어 있는 사람 모두에게 {t:"chat", id, seq, name, text, at …}.
     * 형식 · 도배 위반은 보낸 사람에게만 denied, 채팅 제한(뮤트 · 정지)은 muted. 거르기 · 기록(DB)은 방 잠금 밖에서.
     */
    void chat(RoomHub.Conn<SoccerMatch> c,String text,long now){
        SoccerMatch r=c.room;RoomChat.Draft draft;
        synchronized(r){SoccerMatch.Player p=r.member(c.player);SoccerMatch.require(p.socket!=null,"연결된 게임방에서만 채팅할 수 있어요");draft=r.chat.begin(c.player,p.name,text,now,chatSpam);}
        if(draft==null)return;
        var moderated=chatModeration.moderate(c.player,c.player.toString(),draft.name(),"soccer:"+r.id,draft.text(),now);
        if(moderated.refusal()!=null){hub.event(c,Map.of("t","muted","message",moderated.refusal()));return;}
        Map<String,Object> packet=new LinkedHashMap<>();packet.put("t","chat");
        synchronized(r){if(!hub.connections.containsKey(c.id())||r.players.get(c.player)==null||r.players.get(c.player).left)return;packet.putAll(r.chat.finish(draft,moderated.text(),now));}
        var message=hub.text(packet);for(RoomHub.Conn<SoccerMatch> to:hub.conns(r))hub.event(to,message);
    }
    static double number(JsonNode n,String key){return n.path(key).isNumber()?n.path(key).asDouble():0;}
    @Scheduled(fixedDelay=50, scheduler = com.ssafy.seoulisland.ops.TickSchedulers.GAME_TICKS)
    public void tick(){hub.tick();}
    static JsonNode cleanLook(JsonNode look){return look!=null&&look.isObject()&&look.toString().length()<12_000?look.deepCopy():null;}
    /** 이용 정지: 이 회원의 연결을 모두 끊는다 */
    @Override
    public int disconnect(UUID playerId, String reason, String message) {
        return hub.disconnect(playerId);
    }

    /** 축구 규칙: 화면은 조작만 보내고 위치 · 골 · 공은 SoccerMatch 가 정한다 */
    final class Rules implements RoomGame<SoccerMatch> {
        @Override public UUID id(SoccerMatch r){return r.id;}
        @Override public boolean member(SoccerMatch r,UUID player){SoccerMatch.Player p=r.players.get(player);return p!=null&&!p.left;}
        @Override public Collection<UUID> players(SoccerMatch r){return r.players.keySet();}
        @Override public String attach(SoccerMatch r,UUID player,String session,long now){return r.attach(player,session,now);}
        @Override public void detach(SoccerMatch r,UUID player,String session,long now){r.detach(player,session,now);}
        @Override public void leave(SoccerMatch r,UUID player,long now){r.leave(player,now);}
        @Override public Object welcome(SoccerMatch r,UUID player,long now){return Map.of("t","welcome","room",r.view(player,now,true),"chatMessages",r.chat.history());}
        @Override public void onInput(RoomHub.Conn<SoccerMatch> c,JsonNode message,long now){
            switch(message.path("t").asText()){
                case "input" -> c.room.input(c.player,number(message,"x"),number(message,"z"),message.path("sprint").asBoolean(false),message.path("action").asText(""),message.path("seq").asLong(-1),now);
                case "ready" -> c.room.ready(c.player,message.path("ready").asBoolean(false));
                case "team" -> c.room.team(c.player,message.path("team").asText());
                case "start" -> c.room.start(c.player,now);
                case "leave" -> SoccerService.this.leave(c.player,c.room.id);
                case "roster" -> hub.event(c,Map.of("t","roster","room",c.room.view(c.player,now,true)));
                case "chat" -> chat(c,message.path("text").asText(""),now);
                default -> {}
            }
        }
        @Override public void tick(SoccerMatch r,long now){r.tick(now);}
        @Override public void result(SoccerMatch r){
            List<SoccerResults.Row> rows=r.takeResults();
            if(rows.isEmpty()||results==null)return;
            try{results.record(r.id,rows);}catch(RuntimeException e){org.slf4j.LoggerFactory.getLogger(SoccerService.class).warn("soccer result failed room={}",r.id,e);}
        }
        @Override public Object snapshot(SoccerMatch r,UUID player,long now){return Map.of("t","state","room",r.view(player,now,false));}
        @Override public String closeReason(SoccerMatch r,long now){return r.host==null||r.phase.equals("finished")&&now-r.finishedAt>60_000||r.phase.equals("waiting")&&now-r.created>600_000?"축구 게임방이 종료됐어요":null;}
    }
}
