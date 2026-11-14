package com.ssafy.seoulisland.casino.poker;

import java.security.SecureRandom;
import java.util.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import com.ssafy.seoulisland.casino.CasinoEscrow;
import com.ssafy.seoulisland.game.room.RoomDrain;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 포커 테이블 (메모리). S8:
 * <ul>
 *   <li>사람 좌석마다 설정한 냥을 예치한다. 판이 끝날 때마다 확정 스택을 기록하고
 *       세트 종료나 퇴장 시 냥 지갑으로 정산한다. 새 AI 방은 생성하지 않는다.</li>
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
    private RoomDrain drain;

    /** 테스트에서 직접 만든 서비스는 기존 예치 원장 주입을 사용할 수 있다. */
    @Autowired(required = false)
    void escrow(CasinoEscrow escrow) {
        this.escrow = escrow;
    }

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
    private record SettlementJob(PokerTable room,PokerTable.Seat seat,int chips) {}
    private final Map<String,SettlementJob> pendingSettlements=new LinkedHashMap<>();
    private final Island island;
    private PokerChat chatPolicy=new PokerChat();
    @Autowired void chatPolicy(PokerChat policy){this.chatPolicy=policy;}
    public PokerService(Island island){this.island=island;}
    private void atCasino(PlayerPrincipal me){if(!island.atPokerCasino(me.accountId()))throw new ApiProblem(403,"POKER_TOO_FAR","강원 아일랜드 카지노 안의 포커 테이블에서 이용해 주세요");}
    private void refuseIfDraining(){if(drain!=null)drain.refuseIfDraining();}
    private PokerTable room(UUID id){PokerTable r=rooms.get(id);if(r==null||r.closing)throw new ApiProblem(404,"POKER_NOT_FOUND","게임방이 종료됐어요");return r;}
    public synchronized Object list(PlayerPrincipal me){atCasino(me);return Map.of("items",rooms.values().stream().filter(r->!r.solo&&!r.closing).map(PokerTable::summary).toList());}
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
        PokerTable r=room(id);r.viewerName(me.playerId());long now=System.currentTimeMillis();seen.put(me.playerId(),now);
        if(windowId!=null&&!windowId.isBlank()){
            WindowState previous=windows.get(me.playerId());
            if(previous==null||!previous.token().equals(windowId)||!previous.closed())
                windows.put(me.playerId(),new WindowState(windowId,now,false));
        }
        r.tick(now);sync(r);
        Map<String,Object> view=r.view(me.playerId(),now);
        if(r.spectators.containsKey(me.playerId())&&escrow!=null&&r.hand>r.confirmedHand)view.put("canTakeSeat",false);
        if(escrow!=null){view.put("coinBalance",escrow.coinBalance(me.playerId()));view.put("chipBalance",escrow.loungeBalance(me.playerId()));view.put("buyIn",r.stack);}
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
        return create(me,name,solo,3,PokerTable.STACK);
    }
    public synchronized Object create(PlayerPrincipal me,String name,boolean solo,int rounds,int stack){
        return create(me,name,solo,rounds,stack,"COIN");
    }
    public synchronized Object create(PlayerPrincipal me,String name,boolean solo,int rounds,int stack,String currency){
        atCasino(me);PokerTable.require(!solo,"바로 시작 모드는 종료됐어요. 친구들과 게임방을 만들어 주세요");if(membership.containsKey(me.playerId()))return me(me);
        PokerTable.require(List.of("COIN","LOUNGE_CHIP").contains(currency),"재화를 선택해 주세요");
        refuseIfDraining();
        PokerTable.require(rooms.size()<40,"게임방이 많아요. 잠시 뒤 다시 시도해 주세요");
        String title=name==null||name.isBlank()?me.nickname()+"의 포커":name.strip();PokerTable.require(title.length()<=30,"방 이름은 30자까지 가능해요");
        long now=System.currentTimeMillis();PokerTable r=new PokerTable(title,new SecureRandom(),now,false,rounds,stack);r.currency=currency;r.join(me.playerId(),me.nickname(),now);
        sit(r,me.playerId()); // 냥이 모자라면 여기서 거절 (방은 아직 목록에 없음)
        rooms.put(r.id,r);membership.put(me.playerId(),r.id);return state(me,r.id);
    }
    public synchronized Object join(PlayerPrincipal me,UUID id){
        atCasino(me);UUID current=membership.get(me.playerId());PokerTable.require(current==null||current.equals(id),"먼저 참여 중인 방에서 나와 주세요");
        PokerTable r=room(id);PokerTable.require(!r.solo||id.equals(current),"싱글 플레이 방에는 다른 사람이 참가할 수 없어요");
        boolean seated=r.seats.stream().anyMatch(p->p.id.equals(me.playerId())&&!p.left);
        if(!seated)refuseIfDraining();
        boolean watching=r.spectators.containsKey(me.playerId());
        if(watching)PokerTable.require(!r.confirming&&(escrow==null||r.hand<=r.confirmedHand),"이전 판을 저장하고 있어요. 잠시 뒤 다시 참가해 주세요");
        long now=System.currentTimeMillis();r.join(me.playerId(),me.nickname(),now,watching);
        if(!seated&&!r.setComplete){try{sit(r,me.playerId());}catch(RuntimeException e){r.leave(me.playerId(),now);throw e;}}
        if(watching){r.spectators.remove(me.playerId());r.touch(now);}
        membership.put(me.playerId(),id);return state(me,id);
    }
    public synchronized Object spectate(PlayerPrincipal me,UUID id){
        atCasino(me);UUID current=membership.get(me.playerId());PokerTable.require(current==null||current.equals(id),"먼저 참여 중인 방에서 나와 주세요");
        PokerTable r=room(id);PokerTable.require(!r.solo,"이 방은 관전할 수 없어요");refuseIfDraining();
        if(r.seats.stream().anyMatch(p->p.id.equals(me.playerId())&&!p.left))return state(me,id);
        long now=System.currentTimeMillis();r.spectators.putIfAbsent(me.playerId(),new PokerTable.Spectator(me.playerId(),me.nickname(),r.chatSequence));
        membership.put(me.playerId(),id);r.touch(now);return state(me,id);
    }
    public synchronized Object settings(PlayerPrincipal me,UUID id,String name,Integer rounds,Integer buyIn){
        return settings(me,id,name,rounds,buyIn,null);
    }
    public synchronized Object settings(PlayerPrincipal me,UUID id,String name,Integer rounds,Integer buyIn,String requestedCurrency){
        PokerTable r=room(id);PokerTable.require(rounds!=null&&buyIn!=null,"방 설정을 확인해 주세요");
        String currency=requestedCurrency==null?r.currency:requestedCurrency;
        PokerTable.require(List.of("COIN","LOUNGE_CHIP").contains(currency),"재화를 선택해 주세요");
        r.validateSettings(me.playerId(),name,rounds,buyIn);
        long now=System.currentTimeMillis();
        if(r.roundInSet==0&&!r.setComplete){
            PokerTable.require(!r.confirming&&r.seats.stream().noneMatch(p->p.settling||p.left&&p.escrow!=null),"정산 중이에요. 잠시 뒤 다시 시도해 주세요");
            if(escrow!=null&&(r.stack!=buyIn||!r.currency.equals(currency))){
                Map<String,Integer> previous=new LinkedHashMap<>();List<CasinoEscrow.Reservation> replacements=new ArrayList<>();
                for(var p:r.seats)if(!p.left&&!p.bot){
                    PokerTable.require(p.escrow!=null,"참가 금액을 확인해 주세요");
                    previous.put(p.escrow,p.chips);replacements.add(new CasinoEscrow.Reservation(r.id,p.id,UUID.randomUUID(),buyIn));
                }
                escrow.replacePokerSet(previous,replacements,currency);
                for(var reservation:replacements){var p=r.member(reservation.player());p.session=reservation.session();p.escrow=CasinoEscrow.key(r.id,p.id,p.session);}
            }
            r.name=name.strip();r.rounds=rounds;r.stack=buyIn;r.currency=currency;r.nextSettings=null;
            for(var p:r.seats)if(!p.left){p.chips=buyIn;p.confirmed=buyIn;}
            r.touch(now);
        }else r.scheduleSettings(me.playerId(),name,rounds,buyIn,currency,now);
        return state(me,id);
    }
    public synchronized Object action(PlayerPrincipal me,UUID id,long revision,String kind,Integer amount){
        PokerTable r=room(id);r.member(me.playerId());long now=System.currentTimeMillis();r.tick(now);sync(r);
        if("start".equals(kind)){
            refuseIfDraining();r.version(revision);PokerTable.require(me.playerId().equals(r.host),"방장만 시작할 수 있어요");
            PokerTable.require(!r.confirming&&r.seats.stream().noneMatch(p->p.left&&(p.escrow!=null||p.settling)),"이전 판을 저장하고 있어요. 잠시 뒤 다시 시작해 주세요");
            if(r.setComplete)prepareSet(r,now);
            r.start(me.playerId(),r.revision,now);
        }else r.act(me.playerId(),revision,kind,amount,now);
        sync(r);return state(me,id);
    }
    public synchronized void leave(PlayerPrincipal me,UUID id){
        if(!membership.remove(me.playerId(),id))return;
        PokerTable r=rooms.get(id);seen.remove(me.playerId());windows.remove(me.playerId());if(r!=null){
            if(r.spectators.remove(me.playerId())!=null){r.touch(System.currentTimeMillis());return;}
            r.leave(me.playerId(),System.currentTimeMillis());
            if(r.solo&&r.host==null&&r.phase.equals("playing"))r.finish(false);
            sync(r);if(r.host==null&&!r.phase.equals("playing"))close(r);
        }
    }
    public Map<String,Object> chat(PlayerPrincipal me,UUID id,String raw){
        PokerTable table;String text,name;long now=System.currentTimeMillis();
        synchronized(this){table=room(id);name=table.viewerName(me.playerId());text=chatPolicy.prepare(raw);}
        String moderated=chatPolicy.moderate(me.playerId(),name,id,text,now);
        synchronized(this){
            PokerTable.require(room(id)==table,"게임방이 종료됐어요");table.viewerName(me.playerId());
            table.say(me.playerId(),moderated,now);
            return state(me,id);
        }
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
        for(SettlementJob job:List.copyOf(pendingSettlements.values()))if(job.seat().escrow!=null)settleSeat(job.room(),job.seat(),job.chips());
        boolean draining=drain!=null&&drain.draining();
        for(PokerTable r:List.copyOf(rooms.values())){
            if(r.closing){close(r);continue;}
            r.tick(now);
            for(UUID viewer:List.copyOf(r.spectators.keySet()))if(windowClosed(viewer,now)){
                r.spectators.remove(viewer);membership.remove(viewer,r.id);seen.remove(viewer);windows.remove(viewer);r.touch(now);
            }
            // Keep an absent player's hand until it finishes; only then vacate the seat.
            if(!r.phase.equals("playing"))for(PokerTable.Seat p:r.seats)
                if(!p.bot&&!p.left&&windowClosed(p.id,now)){
                    r.leave(p.id,now);membership.remove(p.id,r.id);seen.remove(p.id);windows.remove(p.id);
                }
            sync(r);
            // drain 중엔 판이 없는 테이블을 바로 닫는다 (진행 중인 판은 끝난 뒤)
            if(!r.phase.equals("playing")&&(r.host==null||draining||now-r.lastActivity>600_000))close(r);
        }
    }

    // ---------- 칩 escrow (S8) ----------

    private void prepareSet(PokerTable r,long now){
        PokerTable.require(r.seats.stream().noneMatch(p->p.escrow!=null||p.settling),"정산 중이에요. 잠시 뒤 다시 시작해 주세요");
        Set<UUID> funded=new HashSet<>();List<CasinoEscrow.Reservation> reservations=new ArrayList<>();
        for(PokerTable.Seat p:r.seats)if(!p.left){
            if(p.bot||escrow==null||(r.currency.equals("COIN")?escrow.coinBalance(p.id):escrow.loungeBalance(p.id))>=r.stack){
                funded.add(p.id);
                if(!p.bot&&escrow!=null)reservations.add(new CasinoEscrow.Reservation(r.id,p.id,UUID.randomUUID(),r.stack));
            }
        }
        PokerTable.require(funded.size()>=2,"참가 금액을 가진 사람이 두 명 이상 필요해요.");
        PokerTable.require(!r.solo||funded.contains(r.host),"참가 금액이 부족해요.");
        if(escrow!=null&&!reservations.isEmpty()){if(r.currency.equals("COIN"))escrow.reserveCoinSet(reservations);else escrow.reserveSet(reservations);}
        r.resetSet(funded,now);
        for(var reservation:reservations){PokerTable.Seat p=r.member(reservation.player());p.session=reservation.session();p.escrow=CasinoEscrow.key(r.id,p.id,p.session);}
    }

    /** 앉기: 실제 사람 좌석의 참가 금액을 방 재화로 예치한다. */
    private void sit(PokerTable r,UUID player){
        if(escrow==null)return;
        PokerTable.Seat s=r.member(player);
        if(s.escrow==null){s.escrow=r.currency.equals("COIN")?escrow.openPokerCoin(r.id,player,s.session,s.chips):escrow.openLounge("poker",r.id,player,s.session,s.chips);s.confirmed=s.chips;}
    }

    /** 판이 끝나면 확정 칩, 나간 사람은 (지금 판에 걸려 있지 않으면) 정산 */
    private void sync(PokerTable r){
        if(escrow==null){r.applySettingsIfSettled(System.currentTimeMillis());return;}
        boolean playing=r.phase.equals("playing");
        if(!playing&&r.hand>r.confirmedHand&&!r.confirming){
            int hand=r.hand;r.confirming=true;Map<String,Integer> stacks=new LinkedHashMap<>();
            for(PokerTable.Seat p:r.seats)if(p.escrow!=null)stacks.put(p.escrow,p.chips);
            escrowWrites.run(()->{
                try{escrow.confirmSet(stacks);}
                catch(RuntimeException failure){synchronized(this){r.confirming=false;}throw failure;}
                synchronized(this){
                    r.confirmedHand=hand;
                    for(PokerTable.Seat p:r.seats)if(p.escrow!=null&&stacks.containsKey(p.escrow))p.confirmed=stacks.get(p.escrow);
                    r.confirming=false;
                    if(r.closing)close(r);
                }
            });
        }
        // A REST poll must not overtake a queued or failed atomic hand confirmation.
        if(!playing&&r.hand>r.confirmedHand)return;
        for(PokerTable.Seat p:r.seats)if(p.escrow!=null&&(p.left||r.setComplete)&&!playing)settleSeat(r,p,p.chips);
        r.applySettingsIfSettled(System.currentTimeMillis());
    }

    /** Keep closing rooms until every deposit is confirmed and settled, including failed inline writes. */
    private void close(PokerTable r){
        r.closing=true;
        for(UUID viewer:r.spectators.keySet())if(membership.remove(viewer,r.id)){seen.remove(viewer);windows.remove(viewer);}
        r.spectators.clear();
        for(PokerTable.Seat p:r.seats)if(membership.remove(p.id,r.id)){seen.remove(p.id);windows.remove(p.id);}
        boolean playing=r.phase.equals("playing");
        if(escrow!=null&&!playing&&r.hand>r.confirmedHand){sync(r);return;}
        for(PokerTable.Seat p:r.seats)if(escrow!=null&&p.escrow!=null)settleSeat(r,p,playing&&p.inHand?p.confirmed:p.chips);
        if(r.seats.stream().noneMatch(p->p.escrow!=null||p.settling))rooms.remove(r.id);
    }

    // 원장 쓰기는 넣은 순서대로 (확정 → 정산). 실패해도 OPEN 으로 남아 refundOpen 이 마지막 확정 칩으로 돌려준다
    private void settleSeat(PokerTable room,PokerTable.Seat seat,int chips){
        if(seat.settling)return;
        String key=seat.escrow;seat.settling=true;pendingSettlements.putIfAbsent(key,new SettlementJob(room,seat,chips));
        escrowWrites.run(()->{
            try{
                escrow.settle(key,chips);
                synchronized(this){if(key.equals(seat.escrow))seat.escrow=null;seat.settling=false;pendingSettlements.remove(key);room.touch(System.currentTimeMillis());room.applySettingsIfSettled(System.currentTimeMillis());}
            }catch(RuntimeException failure){synchronized(this){seat.settling=false;}throw failure;}
        });
    }

    // ---------- drain (S8) ----------

    @Override public String game(){return "poker";}
    @Override public synchronized int activeRooms(){return rooms.size();}
    /** 시간이 다 됨: 남은 테이블을 닫고 정산 (보상 없음 — 칩이 돌아감) */
    @Override public void endAll(String reason,RoomDrain.Rewarder rewarder){
        RuntimeException firstFailure=null;
        synchronized(this){for(PokerTable r:List.copyOf(rooms.values()))try{close(r);}catch(RuntimeException failure){if(firstFailure==null)firstFailure=failure;}}
        escrowWrites.flush(java.time.Duration.ofSeconds(30));
        if(firstFailure!=null)throw firstFailure;
    }
}
