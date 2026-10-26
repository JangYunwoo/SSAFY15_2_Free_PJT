package com.ssafy.seoulisland.survival;

import com.ssafy.seoulisland.game.room.RoomHub;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.stereotype.Service;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.web.socket.*;
import org.springframework.web.socket.handler.ConcurrentWebSocketSessionDecorator;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Service
public class BattleService {
    record Connection(UUID player,BattleMatch room,WebSocketSession socket) {}
    final Map<UUID,BattleMatch> rooms=new ConcurrentHashMap<>();
    final Map<UUID,UUID> membership=new ConcurrentHashMap<>();
    final Map<String,Connection> connections=new ConcurrentHashMap<>();
    final Set<UUID> recorded=ConcurrentHashMap.newKeySet();
    private final BattleStore store;private final JsonMapper mapper;
    public BattleService(BattleStore store,JsonMapper mapper){this.store=store;this.mapper=mapper;}
    @EventListener(ApplicationReadyEvent.class) public void recover(){store.abortPreviousRun();}
    BattleMatch room(UUID id){BattleMatch r=rooms.get(id);if(r==null)throw new ApiProblem(404,"BATTLE_ROOM_NOT_FOUND","경기방이 없어요. 다시 매칭해 주세요");return r;}
    public List<Object> list(){return rooms.values().stream().filter(r->!r.practice&&r.phase.equals("waiting")).map(BattleMatch::summary).toList();}
    public synchronized Object queue(PlayerPrincipal me,JsonNode look){
        UUID existing=membership.get(me.playerId());
        if(existing!=null){BattleMatch old=rooms.get(existing);if(old!=null&&!old.member(me.playerId()).left&&!old.phase.equals("finished"))return old.view(me.playerId(),System.currentTimeMillis(),true);leave(me.playerId(),existing);}
        long now=System.currentTimeMillis();
        BattleMatch r=rooms.values().stream().filter(v->!v.practice&&v.phase.equals("waiting")&&v.players.size()<8).min(Comparator.comparingLong(v->v.created)).orElse(null);
        if(r==null){if(rooms.size()>=16)throw new ApiProblem(503,"BATTLE_BUSY","경기방이 가득 찼어요. 잠시 후 다시 시도해 주세요");r=new BattleMatch(now,new Random());rooms.put(r.id,r);}
        synchronized(r){r.join(me.playerId(),me.nickname(),store.bank(me.playerId()),SurvivalService.cleanLook(look),now);membership.put(me.playerId(),r.id);return r.view(me.playerId(),now,true);}
    }
    public synchronized Object practice(PlayerPrincipal me,JsonNode look){
        UUID existing=membership.get(me.playerId());if(existing!=null)leave(me.playerId(),existing);
        if(rooms.size()>=16)throw new ApiProblem(503,"BATTLE_BUSY","경기방이 가득 찼어요. 잠시 후 다시 시도해 주세요");
        long now=System.currentTimeMillis();BattleMatch r=new BattleMatch(now,new Random());
        r.join(me.playerId(),me.nickname(),store.bank(me.playerId()),SurvivalService.cleanLook(look),now);r.addPracticeBots(now);
        rooms.put(r.id,r);membership.put(me.playerId(),r.id);return r.view(me.playerId(),now,true);
    }
    public Object mine(UUID player){UUID id=membership.get(player);BattleMatch r=id==null?null:rooms.get(id);return r==null?null:r.view(player,System.currentTimeMillis(),true);}
    public synchronized void leave(UUID player,UUID expected){
        if(!membership.remove(player,expected))return;BattleMatch r=rooms.get(expected);if(r!=null)r.leave(player,System.currentTimeMillis());
        for(Connection c:new ArrayList<>(connections.values()))if(c.player.equals(player)&&c.room==r){connections.remove(c.socket.getId());RoomHub.close(c.socket,1000,"경기에서 나갔어요");}
    }
    public void attach(UUID id,PlayerPrincipal me,WebSocketSession raw){
        BattleMatch r=room(id);BattleMatch.require(id.equals(membership.get(me.playerId())),"먼저 매칭에 참가해 주세요");
        WebSocketSession socket=new ConcurrentWebSocketSessionDecorator(raw,500,512*1024);
        synchronized(r){BattleMatch.Fighter p=r.member(me.playerId());String old=p.socket;r.attach(me.playerId(),raw.getId(),System.currentTimeMillis());
            if(old!=null){Connection previous=connections.remove(old);if(previous!=null)RoomHub.close(previous.socket,4009,"다른 창에서 접속했어요");}
            connections.put(raw.getId(),new Connection(me.playerId(),r,socket));send(socket,BattleMatch.map("t","welcome","room",r.view(me.playerId(),System.currentTimeMillis(),true)));
        }
    }
    public void detach(String socket){Connection c=connections.remove(socket);if(c!=null)c.room.detach(c.player,socket,System.currentTimeMillis());}
    public void receive(String socket,JsonNode m){
        Connection c=connections.get(socket);if(c==null)return;long now=System.currentTimeMillis();
        if(m.path("t").asText().equals("leave")){leave(c.player,c.room.id);return;}
        synchronized(c.room){try{
            switch(m.path("t").asText()){
                case "input" -> c.room.input(c.player,m.path("seq").asLong(-1),SurvivalService.num(m,"x"),SurvivalService.num(m,"z"),SurvivalService.num(m,"yaw"),SurvivalService.num(m,"pitch"),m.path("fire").asBoolean(),now);
                case "start" -> {BattleMatch.require(c.player.equals(c.room.host),"방장만 시작할 수 있어요");start(c.room,now);}
                case "action" -> c.room.action(c.player,m.path("kind").asText(),m.path("target").asInt(-1),m.path("token").asText(""),m.path("choice").asText(""),now);
                case "roster" -> send(c.socket,BattleMatch.map("t","roster","room",c.room.view(c.player,now,true)));
                default -> {}
            }
        }catch(IllegalArgumentException ex){send(c.socket,BattleMatch.map("t","denied","message",ex.getMessage()));}}
    }
    void start(BattleMatch r,long now){BattleMatch.require(r.canStart(),"참가자의 연결을 확인한 뒤 시작해 주세요");if(!r.practice)store.started(r);r.start(now);}
    @Scheduled(fixedRate=50)
    public void tick(){
        long now=System.currentTimeMillis();
        for(BattleMatch r:rooms.values())synchronized(r){
            try {
                if(r.canStart()&&(r.practice||now-r.created>=45_000))start(r,now);
                String previous=r.phase;r.tick(now);
                if(!r.practice&&previous.equals("countdown")&&r.phase.equals("waiting"))store.aborted(r.id);
                if(r.phase.equals("finished")&&!recorded.contains(r.id)){if(!r.practice)store.finished(r);recorded.add(r.id);}
                if(now-r.lastBroadcast>=100){r.lastBroadcast=now;for(Connection c:connections.values())if(c.room==r)send(c.socket,BattleMatch.map("t","state","room",r.view(c.player,now,false),"resultSaved",!r.practice&&recorded.contains(r.id)));}
                membership.entrySet().removeIf(e->e.getValue().equals(r.id)&&(!r.players.containsKey(e.getKey())||r.players.get(e.getKey()).left));
                if(r.players.isEmpty()||(r.practice&&r.players.values().stream().noneMatch(p->!p.bot&&!p.left))||(r.phase.equals("finished")&&recorded.contains(r.id)&&now-r.finishedAt>60_000)||(r.phase.equals("waiting")&&now-r.created>600_000)){
                    rooms.remove(r.id);recorded.remove(r.id);for(UUID p:r.players.keySet())membership.remove(p,r.id);
                    for(Connection c:new ArrayList<>(connections.values()))if(c.room==r){connections.remove(c.socket.getId());RoomHub.close(c.socket,1000,"경기방이 종료됐어요");}
                }
            } catch(Exception ex) {
                // A failed result transaction remains pending and is retried without awarding currency.
                org.slf4j.LoggerFactory.getLogger(BattleService.class).warn("Battle room {} persistence/tick failed",r.id,ex);
            }
        }
    }
    private void send(WebSocketSession socket,Object value){try{if(socket.isOpen())socket.sendMessage(new TextMessage(mapper.writeValueAsString(value)));}catch(Exception ex){detach(socket.getId());RoomHub.close(socket,1011,"연결이 끊겼어요");}}
}
