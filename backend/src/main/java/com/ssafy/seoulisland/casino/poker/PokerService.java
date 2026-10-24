package com.ssafy.seoulisland.casino.poker;

import java.security.SecureRandom;
import java.util.*;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;

@Service
public class PokerService {
    /** 지표 (S0): tick 지연 · 처리 시간. 테스트에서 직접 만들면 기록 안 함 */
    private com.ssafy.seoulisland.ops.RealtimeMeters.Tick tickMeter = com.ssafy.seoulisland.ops.RealtimeMeters.Tick.NOOP;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void realtimeMeters(com.ssafy.seoulisland.ops.RealtimeMeters meters) {
        this.tickMeter = meters.tick("poker", 1000, false);
    }

    final Map<UUID,PokerTable> rooms=new LinkedHashMap<>();
    final Map<UUID,UUID> membership=new HashMap<>();
    final Map<UUID,Long> seen=new HashMap<>();
    private final Island island;
    public PokerService(Island island){this.island=island;}
    private void atCasino(PlayerPrincipal me){if(!island.atPokerCasino(me.accountId()))throw new ApiProblem(403,"POKER_TOO_FAR","강원 아일랜드 카지노 안의 포커 테이블에서 이용해 주세요");}
    private PokerTable room(UUID id){PokerTable r=rooms.get(id);if(r==null)throw new ApiProblem(404,"POKER_NOT_FOUND","게임방이 종료됐어요");return r;}
    public synchronized Object list(PlayerPrincipal me){atCasino(me);return Map.of("items",rooms.values().stream().filter(r->!r.solo).map(PokerTable::summary).toList());}
    public synchronized Map<String,Object> me(PlayerPrincipal me){
        UUID id=membership.get(me.playerId());if(id==null)return null;return state(me,id);
    }
    public synchronized Map<String,Object> state(PlayerPrincipal me,UUID id){
        PokerTable r=room(id);r.member(me.playerId());long now=System.currentTimeMillis();seen.put(me.playerId(),now);r.tick(now);return r.view(me.playerId(),now);
    }
    public synchronized Object create(PlayerPrincipal me,String name){
        return create(me,name,false);
    }
    public synchronized Object create(PlayerPrincipal me,String name,boolean solo){
        atCasino(me);if(membership.containsKey(me.playerId()))return me(me);
        PokerTable.require(rooms.size()<40,"게임방이 많아요. 잠시 뒤 다시 시도해 주세요");
        String title=name==null||name.isBlank()?me.nickname()+"의 포커":name.strip();PokerTable.require(title.length()<=30,"방 이름은 30자까지 가능해요");
        long now=System.currentTimeMillis();PokerTable r=new PokerTable(solo?"AI와 혼자 하는 포커":title,new SecureRandom(),now,solo);r.join(me.playerId(),me.nickname(),now);
        if(solo){r.addBot("AI 민트",now);r.addBot("AI 구름",now);r.start(me.playerId(),r.revision,now);}
        rooms.put(r.id,r);membership.put(me.playerId(),r.id);return state(me,r.id);
    }
    public synchronized Object join(PlayerPrincipal me,UUID id){
        atCasino(me);UUID current=membership.get(me.playerId());PokerTable.require(current==null||current.equals(id),"먼저 참여 중인 방에서 나와 주세요");
        PokerTable r=room(id);PokerTable.require(!r.solo||id.equals(current),"싱글 플레이 방에는 다른 사람이 참가할 수 없어요");r.join(me.playerId(),me.nickname(),System.currentTimeMillis());membership.put(me.playerId(),id);return state(me,id);
    }
    public synchronized Object action(PlayerPrincipal me,UUID id,long revision,String kind,Integer amount){
        PokerTable r=room(id);r.member(me.playerId());long now=System.currentTimeMillis();r.tick(now);
        if("start".equals(kind))r.start(me.playerId(),revision,now);else r.act(me.playerId(),revision,kind,amount,now);
        return state(me,id);
    }
    public synchronized void leave(PlayerPrincipal me,UUID id){
        if(!membership.remove(me.playerId(),id))return;
        PokerTable r=rooms.get(id);seen.remove(me.playerId());if(r!=null){r.leave(me.playerId(),System.currentTimeMillis());if(r.host==null)rooms.remove(id);}
    }
    @Scheduled(fixedDelay=1000, scheduler = com.ssafy.seoulisland.ops.TickSchedulers.GAME_TICKS)
    public synchronized void tick(){
        long started = tickMeter.begin();
        try {
            tickNow();
        } finally {
            tickMeter.end(started);
        }
    }

    private void tickNow() {
        long now=System.currentTimeMillis();
        for(PokerTable r:List.copyOf(rooms.values())){
            r.tick(now);
            for(PokerTable.Seat p:r.seats)if(!p.bot&&!p.left&&now-seen.getOrDefault(p.id,0L)>120_000){r.leave(p.id,now);membership.remove(p.id,r.id);seen.remove(p.id);}
            if(r.host==null||!r.phase.equals("playing")&&now-r.lastActivity>600_000){rooms.remove(r.id);for(PokerTable.Seat p:r.seats){membership.remove(p.id,r.id);seen.remove(p.id);}}
        }
    }
}
