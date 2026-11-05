package com.ssafy.seoulisland.casino.poker;

import java.security.SecureRandom;
import java.util.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import com.ssafy.seoulisland.casino.CasinoEscrow;
import com.ssafy.seoulisland.casino.lounge.LoungeService;
import com.ssafy.seoulisland.game.room.RoomDrain;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 포커 테이블 (메모리). S8:
 * <ul>
 *   <li>사람 좌석마다 1,000 카지노 칩을 예치한다. 판이 끝날 때마다 확정 스택을 기록하고
 *       일어나거나 테이블이 닫히면 공용 지갑으로 정산한다. AI는 지갑이 없는 가상 좌석이다.</li>
 *   <li>drain (설계 D-2): 새 테이블 · 참가 · 새 판 거절, 진행 중인 판은 끝까지 (턴 30초 제한이 끝을 보장). 판이 없는 테이블은 닫고 정산</li>
 * </ul>
 */
@Service
public class PokerService implements RoomDrain.Part {
    private static final long WINDOW_GRACE_MS = 5_000;
    private record WindowState(String token, long lastSeen, boolean closed) {}
    /** 지표 (S0): tick 지연 · 처리 시간. 테스트에서 직접 만들면 기록 안 함 */
    private com.ssafy.seoulisland.ops.RealtimeMeters.Tick tickMeter = com.ssafy.seoulisland.ops.RealtimeMeters.Tick.NOOP;

    @Autowired(required = false)
    void realtimeMeters(com.ssafy.seoulisland.ops.RealtimeMeters meters) {
        this.tickMeter = meters.tick("poker", 1000, false);
    }

    private CasinoEscrow escrow;
    private LoungeService lounge;
    private long buyIn;
    private RoomDrain drain;

    /** 테스트에서 직접 만든 서비스는 기존 예치 원장 주입을 사용할 수 있다. */
    @Autowired(required = false)
    void escrow(CasinoEscrow escrow, @Value("${app.casino.poker.buy-in:0}") long buyIn) {
        this.escrow = escrow;
        this.buyIn = Math.max(0, buyIn);
    }
    @Autowired(required = false)
    void lounge(LoungeService lounge) { this.lounge = lounge; }

    /** 칩 확정 · 정산(DB)은 tick 밖 한 줄 스레드로 (TickDbGuard). 없으면 = 테스트에서 직접 만듦: 바로 실행 */
    private com.ssafy.seoulisland.ops.OffTickWriter escrowWrites = com.ssafy.seoulisland.ops.OffTickWriter.inline();

    @Autowired(required = false)
    void offTickWrites(com.ssafy.seoulisland.ops.OffTickWriter writes) {
        this.escrowWrites = writes;
    }

    @Autowired(required = false)
    void drain(RoomDrain drain) {
        this.drain = drain;
        drain.register(this);
    }

    final Map<UUID,PokerTable> rooms=new LinkedHashMap<>();
    final Map<UUID,UUID> membership=new HashMap<>();
    final Map<UUID,Long> seen=new HashMap<>();
    private final Map<UUID,WindowState> windows=new HashMap<>();
    private final Island island;
    public PokerService(Island island){this.island=island;}
    private void atCasino(PlayerPrincipal me){if(!island.atPokerCasino(me.accountId()))throw new ApiProblem(403,"POKER_TOO_FAR","강원 아일랜드 카지노 안의 포커 테이블에서 이용해 주세요");}
    private void refuseIfDraining(){if(drain!=null)drain.refuseIfDraining();}
    private PokerTable room(UUID id){PokerTable r=rooms.get(id);if(r==null)throw new ApiProblem(404,"POKER_NOT_FOUND","게임방이 종료됐어요");return r;}
    public synchronized Object list(PlayerPrincipal me){atCasino(me);return Map.of("items",rooms.values().stream().filter(r->!r.solo).map(PokerTable::summary).toList());}
    public synchronized Map<String,Object> me(PlayerPrincipal me){
        return me(me,null);
    }
    public synchronized Map<String,Object> me(PlayerPrincipal me,String windowId){
        UUID id=membership.get(me.playerId());if(id==null)return null;return state(me,id,windowId);
    }
    public synchronized Map<String,Object> state(PlayerPrincipal me,UUID id){
        return state(me,id,null);
    }
    public synchronized Map<String,Object> state(PlayerPrincipal me,UUID id,String windowId){
        PokerTable r=room(id);r.member(me.playerId());long now=System.currentTimeMillis();seen.put(me.playerId(),now);
        if(windowId!=null&&!windowId.isBlank()){
            WindowState previous=windows.get(me.playerId());
            if(previous==null||!previous.token().equals(windowId)||!previous.closed())
                windows.put(me.playerId(),new WindowState(windowId,now,false));
        }
        r.tick(now);sync(r);
        Map<String,Object> view=r.view(me.playerId(),now);
        if(lounge!=null){view.put("chipBalance",escrow.loungeBalance(me.playerId()));view.put("buyIn",PokerTable.STACK);}
        return view;
    }
    public synchronized void closeWindow(PlayerPrincipal me,UUID id,String windowId){
        if(windowId==null||!id.equals(membership.get(me.playerId())))return;
        WindowState current=windows.get(me.playerId());
        if(current!=null&&current.token().equals(windowId))
            windows.put(me.playerId(),new WindowState(windowId,current.lastSeen(),true));
    }
    private boolean windowClosed(UUID player,long now){
        WindowState state=windows.get(player);
        return state!=null?(state.closed()||now-state.lastSeen()>WINDOW_GRACE_MS)
            :now-seen.getOrDefault(player,0L)>WINDOW_GRACE_MS;
    }
    public synchronized Object create(PlayerPrincipal me,String name){
        return create(me,name,false);
    }
    public synchronized Object create(PlayerPrincipal me,String name,boolean solo){
        atCasino(me);if(membership.containsKey(me.playerId()))return me(me);
        refuseIfDraining();
        if(lounge!=null)lounge.enter(me,"poker-init-"+me.playerId());
        PokerTable.require(rooms.size()<40,"게임방이 많아요. 잠시 뒤 다시 시도해 주세요");
        String title=name==null||name.isBlank()?me.nickname()+"의 포커":name.strip();PokerTable.require(title.length()<=30,"방 이름은 30자까지 가능해요");
        long now=System.currentTimeMillis();PokerTable r=new PokerTable(solo?"AI와 혼자 하는 포커":title,new SecureRandom(),now,solo);r.join(me.playerId(),me.nickname(),now);
        sit(r,me.playerId()); // 냥이 모자라면 여기서 거절 (방은 아직 목록에 없음)
        if(solo){r.addBot("AI 민트",now);r.addBot("AI 구름",now);r.start(me.playerId(),r.revision,now);}
        rooms.put(r.id,r);membership.put(me.playerId(),r.id);return state(me,r.id);
    }
    public synchronized Object join(PlayerPrincipal me,UUID id){
        atCasino(me);UUID current=membership.get(me.playerId());PokerTable.require(current==null||current.equals(id),"먼저 참여 중인 방에서 나와 주세요");
        if(lounge!=null)lounge.enter(me,"poker-init-"+me.playerId());
        PokerTable r=room(id);PokerTable.require(!r.solo||id.equals(current),"싱글 플레이 방에는 다른 사람이 참가할 수 없어요");
        boolean seated=r.seats.stream().anyMatch(p->p.id.equals(me.playerId())&&!p.left);
        if(!seated)refuseIfDraining();
        long now=System.currentTimeMillis();r.join(me.playerId(),me.nickname(),now);
        if(!seated){try{sit(r,me.playerId());}catch(RuntimeException e){r.leave(me.playerId(),now);throw e;}}
        membership.put(me.playerId(),id);return state(me,id);
    }
    public synchronized Object action(PlayerPrincipal me,UUID id,long revision,String kind,Integer amount){
        PokerTable r=room(id);r.member(me.playerId());long now=System.currentTimeMillis();r.tick(now);sync(r);
        if("start".equals(kind)){refuseIfDraining();r.start(me.playerId(),revision,now);}else r.act(me.playerId(),revision,kind,amount,now);
        sync(r);return state(me,id);
    }
    public synchronized Map<String,Object> sendChat(PlayerPrincipal me,UUID id,String text){
        PokerTable r=room(id);
        PokerTable.require(id.equals(membership.get(me.playerId())),"먼저 게임방에 참가해 주세요");
        return r.say(me.playerId(),text,System.currentTimeMillis());
    }
    public synchronized void leave(PlayerPrincipal me,UUID id){
        if(!membership.remove(me.playerId(),id))return;
        PokerTable r=rooms.get(id);seen.remove(me.playerId());windows.remove(me.playerId());if(r!=null){r.leave(me.playerId(),System.currentTimeMillis());sync(r);if(r.host==null)close(r);}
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
        boolean draining=drain!=null&&drain.draining();
        for(PokerTable r:List.copyOf(rooms.values())){
            r.tick(now);
            // Keep an absent player's hand until it finishes; only then vacate the seat.
            if(!r.phase.equals("playing"))for(PokerTable.Seat p:r.seats)
                if(!p.bot&&!p.left&&windowClosed(p.id,now)){
                    r.leave(p.id,now);membership.remove(p.id,r.id);seen.remove(p.id);windows.remove(p.id);
                }
            sync(r);
            // drain 중엔 판이 없는 테이블을 바로 닫는다 (진행 중인 판은 끝난 뒤)
            if(r.host==null||!r.phase.equals("playing")&&(draining||now-r.lastActivity>600_000))close(r);
        }
    }

    // ---------- 칩 escrow (S8) ----------

    /** 앉기: 실제 사람 좌석은 싱글 플레이에서도 공용 칩을 예치한다. */
    private void sit(PokerTable r,UUID player){
        if(escrow==null||r.solo&&lounge==null)return;
        PokerTable.Seat s=r.member(player);
        if(s.escrow==null){s.escrow=lounge==null?escrow.open("poker",r.id,player,s.session,s.chips,buyIn):escrow.openLounge("poker",r.id,player,s.session,s.chips);s.confirmed=s.chips;}
    }

    /** 판이 끝나면 확정 칩, 나간 사람은 (지금 판에 걸려 있지 않으면) 정산 */
    private void sync(PokerTable r){
        if(escrow==null)return;
        boolean playing=r.phase.equals("playing");
        if(!playing&&r.hand>r.confirmedHand){
            r.confirmedHand=r.hand;
            for(PokerTable.Seat p:r.seats)if(p.escrow!=null&&!p.left){p.confirmed=p.chips;confirmLater(p.escrow,p.chips);}
        }
        for(PokerTable.Seat p:r.seats)if(p.escrow!=null&&p.left&&!(playing&&p.inHand)){settleLater(p.escrow,p.chips);p.escrow=null;}
    }

    /** 테이블 닫기: 남은 자리 정산. 판 도중이면 그 판은 없던 일 — 마지막 확정 칩으로 (모두 같은 기준이라 칩 합이 맞음) */
    private void close(PokerTable r){
        rooms.remove(r.id);
        boolean playing=r.phase.equals("playing");
        for(PokerTable.Seat p:r.seats){
            membership.remove(p.id,r.id);seen.remove(p.id);windows.remove(p.id);
            if(escrow!=null&&p.escrow!=null){settleLater(p.escrow,playing&&p.inHand?p.confirmed:p.chips);p.escrow=null;}
        }
    }

    // 원장 쓰기는 넣은 순서대로 (확정 → 정산). 실패해도 OPEN 으로 남아 refundOpen 이 마지막 확정 칩으로 돌려준다
    private void confirmLater(String key,int chips){CasinoEscrow e=escrow;escrowWrites.run(()->e.confirm(key,chips));}
    private void settleLater(String key,int chips){CasinoEscrow e=escrow;escrowWrites.run(()->e.settle(key,chips));}

    // ---------- drain (S8) ----------

    @Override public String game(){return "poker";}
    @Override public synchronized int activeRooms(){return rooms.size();}
    /** 시간이 다 됨: 남은 테이블을 닫고 정산 (보상 없음 — 칩이 돌아감) */
    @Override public synchronized void endAll(String reason,RoomDrain.Rewarder rewarder){for(PokerTable r:List.copyOf(rooms.values()))close(r);escrowWrites.flush(java.time.Duration.ofSeconds(30));}
}
