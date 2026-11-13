package com.ssafy.seoulisland.survival;

import java.util.*;
import java.util.concurrent.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.web.socket.*;
import org.springframework.web.socket.handler.ConcurrentWebSocketSessionDecorator;
import jakarta.annotation.PreDestroy;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@com.ssafy.seoulisland.ops.role.ConditionalOnAppRole(com.ssafy.seoulisland.ops.role.AppRole.ARENA)
@Service
public class BattleService {
    record Connection(UUID player,BattleMatch room,WebSocketSession socket,InputBudget budget) {
        Connection(UUID player,BattleMatch room,WebSocketSession socket){this(player,room,socket,new InputBudget());}
    }
    /**
     * 소켓 하나의 입력 수 제한 (5번 추가할 일 H1 · C-1). 토큰 버킷: 초당 {@value #RATE}개, 묶음 {@value #BURST}개.
     * 정상 클라이언트는 input 50ms(초당 20개) + 클릭 · 조작 몇 개라 닿지 않는다. 넘친 메시지는 버리고,
     * 버리는 일이 {@value #SUSTAINED_MS}ms 넘게 이어지면 (1초 넘게 끊기면 새로 셈) 연결을 닫는다. chat 은 따로 도배 규칙이 있어 세지 않는다.
     */
    static final class InputBudget {
        static final double RATE=60,BURST=120;static final long SUSTAINED_MS=10_000,QUIET_MS=1_000;
        enum Verdict{ACCEPT,DROP,CLOSE}
        private double tokens=BURST;private long refilledAt=Long.MIN_VALUE,overSince=-1,lastDropAt;
        synchronized Verdict take(long now){
            if(refilledAt!=Long.MIN_VALUE&&now>refilledAt)tokens=Math.min(BURST,tokens+(now-refilledAt)*RATE/1000.0);
            if(refilledAt==Long.MIN_VALUE||now>refilledAt)refilledAt=now;
            if(tokens>=1){tokens-=1;return Verdict.ACCEPT;}
            if(overSince<0||now-lastDropAt>QUIET_MS)overSince=now;
            lastDropAt=now;
            return now-overSince>SUSTAINED_MS?Verdict.CLOSE:Verdict.DROP;
        }
    }
    final Map<UUID,BattleMatch> rooms=new ConcurrentHashMap<>();
    final Map<UUID,UUID> membership=new ConcurrentHashMap<>();
    final Map<String,Connection> connections=new ConcurrentHashMap<>();
    final Set<UUID> recorded=ConcurrentHashMap.newKeySet();
    final Map<UUID,CompletableFuture<Void>> saving=new ConcurrentHashMap<>();
    private final Map<UUID,Lifecycle> lifecycles=new ConcurrentHashMap<>();
    private static final class Lifecycle {
        StartAttempt start;
        boolean abortRequired;
        /** D-4: 전원 이탈 중단 기록을 이미 요청함 (abortRequired 가 저장 뒤 false 로 돌아가도 다시 내지 않게) */
        boolean allLeftRequested;
        Object inFlight;
        BattleStore.Result result;
        /** 관리자 강제 종료 기록 (A-3 5단계). 큐가 차서 거절되면 pending 으로 두고 tick 이 다시 낸다 (같은 auditId) */
        BattleStore.AdminEndRecord adminAudit;
        boolean adminAuditPending,adminAuditInFlight;
        final CompletableFuture<Void> adminAuditSaved=new CompletableFuture<>();
    }
    private static final class StartAttempt {
        final BattleStore.Start snapshot;
        final int revision;
        final CompletableFuture<Void> completion=new CompletableFuture<>();
        boolean committed,cancelled;
        StartAttempt(BattleStore.Start snapshot,int revision){this.snapshot=snapshot;this.revision=revision;}
    }
    private record AbortAttempt(UUID id,String reason) {}
    private final ThreadPoolExecutor persistence;
    private final long drainMillis;
    private volatile boolean closing;
    private final BattleStore store;private final JsonMapper mapper;private final BattleChatModeration chatModeration;
    private final java.security.SecureRandom codeRandom=new java.security.SecureRandom();
    private final BattleOutbound outbound;
    private BattleFpsBridge fpsBridge;
    @Autowired void fpsBridge(@org.springframework.beans.factory.annotation.Value("${FPS_INTERNAL_URL:http://127.0.0.1:5281}") String url,
                              @org.springframework.beans.factory.annotation.Value("${FPS_BRIDGE_SECRET:}") String secret){
        fpsBridge=new BattleFpsBridge(url,secret,mapper);
    }
    public Object fpsSession(UUID roomId,UUID player,String loadingId){
        BattleMatch r=room(roomId);
        synchronized(r){
            BattleMatch.require(roomId.equals(membership.get(player))&&r.fps!=null&&Set.of("loading","countdown","playing").contains(r.phase)&&!r.member(player).left,"진행 중인 FPS 경기 참가자만 입장할 수 있어요");
            BattleMatch.require(r.fps.loadingId.equals(loadingId),"이전 경기 준비 요청이에요. 대기실에서 다시 시작해 주세요");
        }
        return fpsBridge.ticket(r,player,loadingId);
    }
    @Autowired public BattleService(BattleStore store,JsonMapper mapper,BattleChatModeration chatModeration){this(store,mapper,chatModeration,16,2_000);}
    BattleService(BattleStore store,JsonMapper mapper){this(store,mapper,new BattleChatModeration(),16,2_000);}
    BattleService(BattleStore store,JsonMapper mapper,int queueCapacity,long drainMillis){
        this(store,mapper,new BattleChatModeration(),queueCapacity,drainMillis);
    }
    BattleService(BattleStore store,JsonMapper mapper,BattleChatModeration chatModeration,int queueCapacity,long drainMillis){
        this.store=store;this.mapper=mapper;this.chatModeration=chatModeration;
        this.drainMillis=drainMillis;
        persistence=new ThreadPoolExecutor(1,1,0,TimeUnit.MILLISECONDS,new ArrayBlockingQueue<>(queueCapacity),task->{Thread thread=new Thread(task,"battle-persistence");thread.setDaemon(true);return thread;},new ThreadPoolExecutor.AbortPolicy());
        outbound=new BattleOutbound((socket,error)->{detach(socket.getId());com.ssafy.seoulisland.game.room.RoomHub.close(socket,1011,"연결이 끊겼어요");});
    }
    @PreDestroy public void close(){
        closing=true;
        for(BattleMatch r:rooms.values())synchronized(r){
            Lifecycle state=lifecycles.get(r.id);
            if(state!=null&&state.start!=null){state.start.cancelled=true;if(state.start.committed)state.abortRequired=true;}
            if(state!=null&&state.abortRequired&&state.inFlight==null)submitAbort(r,state);
            if(state!=null)submitAdminAudit(r,state);
        }
        connections.clear();outbound.close();persistence.shutdown();
        try{if(!persistence.awaitTermination(drainMillis,TimeUnit.MILLISECONDS))persistence.shutdownNow();}
        catch(InterruptedException ex){persistence.shutdownNow();Thread.currentThread().interrupt();}
        var stopped=new CancellationException("Battle persistence stopped");
        for(BattleMatch r:rooms.values())synchronized(r){
            Lifecycle state=lifecycles.get(r.id);
            if(state!=null&&state.start!=null)state.start.completion.completeExceptionally(stopped);
            CompletableFuture<Void> save=saving.remove(r.id);if(save!=null)save.completeExceptionally(stopped);
        }
    }
    @EventListener(ApplicationReadyEvent.class) public void recover(){store.abortPreviousRun();}
    /** 배포 drain (1번 작업 7단계): 새 방 · 새 참가 거절, 돌던 판은 /ws/<색>/battle/ 로 끝까지. 직접 만든 테스트에서는 null */
    private com.ssafy.seoulisland.game.room.RoomDrain drain;
    @Autowired(required=false) void drain(com.ssafy.seoulisland.game.room.RoomDrain drain){this.drain=drain;drain.register(drainPart());}
    com.ssafy.seoulisland.game.room.RoomDrain.Part drainPart(){
        return new com.ssafy.seoulisland.game.room.RoomDrain.Part(){
            @Override public String game(){return "battle";}
            /** 끝나지 않았거나 결과를 아직 저장하지 못한 판 (연습판 포함) */
            @Override public int activeRooms(){int n=0;for(BattleMatch r:rooms.values())synchronized(r){if(!r.phase.equals("finished")||!recorded.contains(r.id))n++;}return n;}
            /** 시간이 다 되면 남은 판은 종료 신호 때 close() 가 기존 규칙(시작 기록 취소 · 환불)으로 정리한다 */
            @Override public void endAll(String reason,com.ssafy.seoulisland.game.room.RoomDrain.Rewarder rewarder){}
        };
    }
    /** 새 방 · 새 참가 입구 (queue · create · joinRoom · practice): 기능 스위치 ROOM_BATTLE (9번 2-d) → 배포 drain */
    private void refuseIfDraining(){if(switches!=null)switches.require(com.ssafy.seoulisland.admin.ops.FeatureSwitch.ROOM_BATTLE);if(drain!=null)drain.refuseIfDraining();}
    private com.ssafy.seoulisland.admin.ops.FeatureSwitches switches;
    @Autowired(required=false) void switches(com.ssafy.seoulisland.admin.ops.FeatureSwitches switches){this.switches=switches;}
    private ApiProblem busy(){return new ApiProblem(503,"BATTLE_BUSY","현재 안정 경기 슬롯을 모두 사용 중이에요. 경기가 끝난 뒤 다시 확인해 주세요");}
    /** arena 합계 한도 (1번 추가할 일 1). 직접 만든 테스트에서는 null = 배틀로얄 혼자 */
    private com.ssafy.seoulisland.game.room.ServerCapacity capacity;
    @Autowired(required=false) void capacity(com.ssafy.seoulisland.game.room.ServerCapacity capacity){
        this.capacity=capacity;capacity.register("battle",()->BattleCapacityPolicy.score(rooms.values()));
    }
    private BattleCapacityPolicy.Envelope envelope(){
        if(capacity==null)return BattleCapacityPolicy.Envelope.ALONE;
        return new BattleCapacityPolicy.Envelope(capacity.usedByOthers("battle"),capacity.budget(com.ssafy.seoulisland.game.room.ServerCapacity.ARENA));
    }
    /** 배틀로얄 혼자로도 안 되면 BATTLE_BUSY (예전 그대로), 다른 arena 게임과 합쳐서 넘치면 SERVER_ROOMS_FULL "지금 방이 꽉 찼어요" */
    private ApiProblem full(boolean aloneOk){return aloneOk?com.ssafy.seoulisland.game.room.ServerCapacity.full():busy();}
    private void requireRoomCapacity(int players){
        if(rooms.size()>=16||!BattleCapacityPolicy.canCreate(rooms.values(),players))throw busy();
        if(!BattleCapacityPolicy.canCreate(rooms.values(),players,envelope()))throw full(true);
    }
    private void requireJoinCapacity(BattleMatch room){
        if(!BattleCapacityPolicy.canJoin(rooms.values(),room))throw busy();
        if(!BattleCapacityPolicy.canJoin(rooms.values(),room,envelope()))throw full(true);
    }
    /** 입장 응답에 이 판이 도는 프로세스의 소켓 주소 (색 고정). 재접속이 같은 노드 · 같은 색으로 간다 */
    Object addressed(BattleMatch r,Object view){
        if(drain==null||!(view instanceof Map<?,?> m))return view;
        Map<String,Object> out=new LinkedHashMap<>();m.forEach((k,v)->out.put(String.valueOf(k),v));out.put("ws",drain.socketPath("battle",r.id));return out;
    }
    BattleMatch room(UUID id){BattleMatch r=rooms.get(id);if(r==null)throw new ApiProblem(404,"BATTLE_ROOM_NOT_FOUND","경기방이 없어요. 다시 매칭해 주세요");return r;}
    public List<Object> list(){return rooms.values().stream().filter(r->!r.practice&&r.phase.equals("waiting")&&r.visibility.equals("public")).sorted(Comparator.comparingLong(r->r.created)).map(BattleMatch::summary).toList();}
    public Object queue(PlayerPrincipal me,JsonNode look){return queue(me,look,null);}
    public synchronized Object queue(PlayerPrincipal me,JsonNode look,String fpsMap){
        UUID existing=membership.get(me.playerId());
        if(existing!=null){
            BattleMatch old=rooms.get(existing);
            if(old!=null)synchronized(old){if(rooms.get(existing)==old&&old.players.containsKey(me.playerId())&&!old.member(me.playerId()).left&&!old.phase.equals("finished"))return addressed(old,old.view(me.playerId(),System.currentTimeMillis(),true));}
            leave(me.playerId(),existing);
        }
        refuseIfDraining();
        JsonNode bank=store.bank(me.playerId()),cleanLook=SurvivalService.cleanLook(look);
        while(true){
            long now=System.currentTimeMillis();
            // 상주 에이전트 방을 먼저 (바로 함께 시작할 사람이 있으니) · 꽉 찬 상주 방도 에이전트가 비켜 주므로 들어갈 수 있다
            BattleMatch r=rooms.values().stream().filter(v->{synchronized(v){return Objects.equals(fpsMap,v.fps==null?null:v.fps.mapId)&&!v.practice&&v.lobbyMode.equals("queue")&&v.phase.equals("waiting")&&(v.players.size()<8||v.agentSeats()>0)&&BattleCapacityPolicy.canJoin(rooms.values(),v,envelope());}})
                .min(Comparator.<BattleMatch>comparingInt(v->v.resident?0:1).thenComparingLong(v->v.created)).orElse(null);
            if(r==null){
                requireRoomCapacity(1);
                r=new BattleMatch(now,new Random());r.manualStart=true;r.gameMode="team";
                if(fpsMap!=null)r.fps=new BattleFpsBridge.Match(fpsMap);
                synchronized(r){r.join(me.playerId(),me.nickname(),bank,cleanLook,now);rooms.put(r.id,r);membership.put(me.playerId(),r.id);return addressed(r,r.view(me.playerId(),now,true));}
            }
            synchronized(r){
                if(rooms.get(r.id)!=r||!r.phase.equals("waiting")||(r.players.size()>=8&&r.agentSeats()==0))continue;
                UUID yielded=r.players.size()>=8?r.yieldAgent():null;if(yielded!=null)membership.remove(yielded,r.id);
                r.join(me.playerId(),me.nickname(),bank,cleanLook,now);membership.put(me.playerId(),r.id);humanJoined(r,now);return addressed(r,r.view(me.playerId(),now,true));
            }
        }
    }
    public synchronized Object create(PlayerPrincipal me,JsonNode look,String name,String visibility){return create(me,look,name,visibility,"solo");}
    public synchronized Object create(PlayerPrincipal me,JsonNode look,String name,String visibility,String gameMode){
        return create(me,look,name,visibility,gameMode,null);
    }
    public synchronized Object create(PlayerPrincipal me,JsonNode look,String name,String visibility,String gameMode,String fpsMap){
        requireAvailable(me.playerId(),null);refuseIfDraining();String cleaned=name==null?"":name.strip().replaceAll("\\s+"," ");
        BattleMatch.require(!cleaned.isEmpty()&&cleaned.codePointCount(0,cleaned.length())<=32&&cleaned.codePoints().noneMatch(Character::isISOControl),"방 이름은 1~32자로 입력해 주세요");
        BattleMatch.require(Set.of("public","private").contains(visibility),"공개 또는 비공개 방을 골라 주세요");
        BattleMatch.require(Set.of("solo","team").contains(gameMode),"개인전 또는 2팀전을 골라 주세요");
        requireRoomCapacity(1);
        long now=System.currentTimeMillis();BattleMatch r=new BattleMatch(now,new Random());r.manualStart=true;r.lobbyMode="custom";r.roomName=cleaned;r.visibility=visibility;r.gameMode=gameMode;
        if(fpsMap!=null)r.fps=new BattleFpsBridge.Match(fpsMap);
        String code;do{String alphabet="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";StringBuilder value=new StringBuilder(6);for(int i=0;i<6;i++)value.append(alphabet.charAt(codeRandom.nextInt(alphabet.length())));code=value.toString();}while(hasCode(code));r.joinCode=code;
        r.join(me.playerId(),me.nickname(),store.bank(me.playerId()),SurvivalService.cleanLook(look),now);rooms.put(r.id,r);membership.put(me.playerId(),r.id);return addressed(r,r.view(me.playerId(),now,true));
    }
    private boolean hasCode(String code){return rooms.values().stream().anyMatch(r->code.equals(r.joinCode));}
    public synchronized Object rematch(PlayerPrincipal me,UUID id){
        BattleMatch previous=room(id);
        synchronized(previous){
            BattleMatch.require(previous.fps!=null&&!previous.practice&&previous.phase.equals("finished")&&
                ("last_standing".equals(previous.endReason)||"time_limit".equals(previous.endReason)),"정상 종료된 대전에서 재경기를 시작해 주세요");
            var player=previous.member(me.playerId());
            UUID active=membership.get(me.playerId());
            if(previous.rematchRoom!=null&&previous.rematchRoom.equals(active)){
                BattleMatch next=room(active);
                return addressed(next,next.view(me.playerId(),System.currentTimeMillis(),true));
            }
            BattleMatch.require(!player.left&&id.equals(active),"이 경기에 참가했던 플레이어만 재경기에 참가할 수 있어요");
            if(previous.rematchRoom==null){
                refuseIfDraining();requireRoomCapacity(1);
                create(me,player.look,previous.roomName,previous.visibility,previous.gameMode,previous.fps.mapId);
                previous.rematchRoom=membership.get(me.playerId());
            }else{
                BattleMatch next=room(previous.rematchRoom);
                synchronized(next){
                    BattleMatch.require(next.phase.equals("waiting"),"이미 시작한 재경기예요. 새 대기실을 만들어 주세요");
                    refuseIfDraining();requireJoinCapacity(next);
                    joinRoom(me,next,player.look);
                }
            }
            BattleMatch next=room(previous.rematchRoom);
            if(next.gameMode.equals("team"))next.member(me.playerId()).team=player.team;
            return addressed(next,next.view(me.playerId(),System.currentTimeMillis(),true));
        }
    }
    public synchronized Object join(PlayerPrincipal me,UUID id,JsonNode look){BattleMatch r=room(id);BattleMatch.require(r.visibility.equals("public"),"비공개 방은 참가 코드로 입장해 주세요");return joinRoom(me,r,look);}
    public synchronized Object joinCode(PlayerPrincipal me,String code,JsonNode look){
        String cleaned=code==null?"":code.strip().toUpperCase(Locale.ROOT);BattleMatch.require(cleaned.matches("[A-HJ-NP-Z2-9]{6}"),"6자리 참가 코드를 입력해 주세요");
        BattleMatch r=rooms.values().stream().filter(v->cleaned.equals(v.joinCode)).findFirst().orElseThrow(()->new ApiProblem(404,"BATTLE_ROOM_NOT_FOUND","참가 코드를 확인해 주세요"));return joinRoom(me,r,look);
    }
    private Object joinRoom(PlayerPrincipal me,BattleMatch r,JsonNode look){
        requireAvailable(me.playerId(),r.id);JsonNode bank=store.bank(me.playerId());long now=System.currentTimeMillis();
        synchronized(r){
            if(rooms.get(r.id)!=r)throw new ApiProblem(404,"BATTLE_ROOM_NOT_FOUND","경기방이 없어요. 다시 매칭해 주세요");
            if(r.players.containsKey(me.playerId())&&!r.member(me.playerId()).left)return addressed(r,r.view(me.playerId(),now,true));
            BattleMatch.require(!r.practice&&r.phase.equals("waiting"),"이미 시작했거나 종료된 방에는 새로 참가할 수 없어요");
            refuseIfDraining();
            requireJoinCapacity(r);
            UUID yielded=r.players.size()>=8?r.yieldAgent():null;if(yielded!=null)membership.remove(yielded,r.id);
            r.join(me.playerId(),me.nickname(),bank,SurvivalService.cleanLook(look),now);membership.put(me.playerId(),r.id);humanJoined(r,now);return addressed(r,r.view(me.playerId(),now,true));
        }
    }

    // ---------- 상주 에이전트 (작업지시 3번 "배틀그라운드 상시 매칭 인원") ----------
    /** 상주 방 하나에 앉는 에이전트 수. 에이전트는 방이 꽉 찼을 때만 사람에게 자리를 비켜 준다 */
    static final int RESIDENTS_PER_ROOM=3;
    private int residentRooms=2;
    @org.springframework.beans.factory.annotation.Value("${app.agents.battle.resident-rooms:2}") void residentRooms(int rooms){this.residentRooms=Math.max(0,Math.min(6,rooms));}
    private org.springframework.beans.factory.ObjectProvider<com.ssafy.seoulisland.agent.AgentGameSkill> skills;
    @Autowired(required=false) void gameSkill(org.springframework.beans.factory.ObjectProvider<com.ssafy.seoulisland.agent.AgentGameSkill> skills){this.skills=skills;}

    private com.ssafy.seoulisland.agent.IdleAgentPicker idleAgents;
    @Autowired(required=false) void idleAgents(com.ssafy.seoulisland.agent.IdleAgentPicker idleAgents){this.idleAgents=idleAgents;}
    private com.ssafy.seoulisland.mvp.CustomizationService looks;
    @Autowired(required=false) void looks(com.ssafy.seoulisland.mvp.CustomizationService looks){this.looks=looks;}
    /** 에이전트가 섬에서 입는 생김새 (사람이 보내는 look 과 같은 정리를 거친다). 없거나 실패하면 null */
    JsonNode agentLook(UUID agent){
        if(looks==null)return null;
        try{JsonNode look=looks.lookOf(agent);return look==null?null:SurvivalService.cleanLook(look);}
        catch(RuntimeException ex){return null;}
    }
    private Map<String,Object> agentSkill(UUID agent){
        var skill=skills==null?null:skills.getIfAvailable();
        try{return skill==null?null:skill.battleProfile(agent);}catch(RuntimeException ex){return null;}
    }
    /** 이 에이전트가 지금 다른 방에 앉아 있거나 앉을 수 없음 */
    boolean agentBusy(UUID agent){
        UUID id=membership.get(agent);if(id==null)return false;
        BattleMatch r=rooms.get(id);if(r==null)return false;
        synchronized(r){return r.players.containsKey(agent)&&!r.member(agent).left;}
    }
    /** 방장이 AI로 채우기 수를 바꿈 (대기실 메시지 aiFill) */
    private synchronized void setAiFill(Connection connection,int count){
        List<UUID> out;
        synchronized(connection.room){
            try{out=connection.room.setAiFill(connection.player,count);}
            catch(IllegalArgumentException ex){send(connection.socket,BattleMatch.map("t","denied","message",ex.getMessage()));return;}
        }
        for(UUID agent:out)membership.remove(agent,connection.room.id);
    }
    /** 방장이 시작을 누름: AI로 채우기 수만큼 쉬는 에이전트를 실제로 앉힌다 (모자라면 있는 만큼). 시작 검사는 그다음 */
    synchronized void fillAgents(BattleMatch r,UUID by,long now){
        int need;
        synchronized(r){if(!Objects.equals(r.host,by)||rooms.get(r.id)!=r)return;need=r.pendingFill();}
        if(need<=0||idleAgents==null)return;
        List<com.ssafy.seoulisland.agent.IdleAgentPicker.Pick> picks;
        try{picks=idleAgents.pick(need,this::agentUnavailable);}
        catch(RuntimeException ex){org.slf4j.LoggerFactory.getLogger(BattleService.class).warn("battle ai fill failed: {}",ex.toString());return;}
        for(var pick:picks){
            Map<String,Object> skill=agentSkill(pick.playerId());JsonNode look=agentLook(pick.playerId());
            synchronized(r){
                if(r.pendingFill()<=0||!r.phase.equals("waiting"))break;
                r.seatAgent(pick.playerId(),pick.nickname(),skill,look,now).fill=true;membership.put(pick.playerId(),r.id);
            }
        }
    }
    /** AI로 채우기 후보에서 뺄 에이전트: 이미 방에 있음 · 가상 경기 뒤 교대 쉬는 중 */
    boolean agentUnavailable(UUID agent){return agentBusy(agent)||resting(agent,System.currentTimeMillis());}

    // ---------- 사람이 안 오면 에이전트끼리 가상 경기 · 교대 ----------
    private long simulateAfterMs=600_000,rotationCooldownMs=1_800_000;
    @org.springframework.beans.factory.annotation.Value("${app.agents.battle.simulate-after-minutes:10}") void simulateAfter(int minutes){simulateAfterMs=Math.max(1,minutes)*60_000L;}
    @org.springframework.beans.factory.annotation.Value("${app.agents.battle.rotation-cooldown-minutes:30}") void rotationCooldown(int minutes){rotationCooldownMs=Math.max(0,minutes)*60_000L;}
    /** 가상 경기를 마친 에이전트 → 다시 상주 방 · 채우기에 앉을 수 있는 시각 */
    final Map<UUID,Long> restingUntil=new ConcurrentHashMap<>();
    /** 가상 경기 결과 (에이전트가 GET me 로 한 번 본다, 나가기 · 새로 앉기에서 지움) */
    final Map<UUID,Map<String,Object>> simulatedResults=new ConcurrentHashMap<>();
    boolean resting(UUID agent,long now){Long until=restingUntil.get(agent);if(until==null)return false;if(until>now)return true;restingUntil.remove(agent,until);return false;}
    /** 방 잠금 안 (tick): 사람 없는 상주 방 타이머. 사람이 한 명이라도 있으면 멈추고, 다 차면 가상 경기 */
    private void residentTimer(BattleMatch r,Lifecycle state,long now){
        if(!r.resident||!r.phase.equals("waiting")||state.start!=null||state.inFlight!=null||state.abortRequired)return;
        if(r.humans()>0||r.agentSeats()<2){r.humanlessSince=0;return;}
        if(r.humanlessSince==0){r.humanlessSince=now;return;}
        if(now-r.humanlessSince>=simulateAfterMs)simulate(r,now);
    }
    /** 에이전트끼리 가상 경기: 숙련도 + 운으로 결과를 만들어 보통 경기처럼 저장 (보상 절반), 에이전트는 방을 비우고 교대 쉼 */
    private void simulate(BattleMatch r,long now){
        List<BattleMatch.Fighter> agents=r.players.values().stream().filter(p->p.agent&&!p.left).toList();
        BattleStore.Result result=BattleSimulation.simulate(UUID.randomUUID(),agents,r.random);
        Set<UUID> ids=new HashSet<>();
        for(BattleStore.Row row:result.rows()){
            BattleMatch.Fighter p=r.players.remove(row.playerId());ids.add(row.playerId());
            membership.remove(row.playerId(),r.id);restingUntil.put(row.playerId(),now+rotationCooldownMs);
            Map<String,Object> v=new LinkedHashMap<>();
            v.put("roomId",r.id);v.put("phase","finished");v.put("resident",true);v.put("simulated",true);
            v.put("players",result.rows().size());v.put("humans",0);v.put("agents",result.rows().size());
            v.put("alive",row.placement()==1);v.put("placement",row.placement());v.put("kills",row.kills());v.put("skill",p==null?null:p.skill);
            simulatedResults.put(row.playerId(),v);
        }
        r.humanlessSince=0;r.rosterVersion++;
        String mode=r.gameMode;
        try{persistence.execute(()->{
            try{store.simulatedSnapshot(result,mode);observeAgents(result,ids);}
            catch(Exception ex){persistenceFailure(r,ex);}
        });}catch(RejectedExecutionException ex){persistenceFailure(r,ex);}
    }

    /** 사람이 상주 방에 들어옴: 처음 들어온 시각 (시작은 방장인 사람이 직접) */
    private void humanJoined(BattleMatch r,long now){
        if(r.resident&&r.firstHumanAt==0)r.firstHumanAt=now;
    }

    /** 에이전트 한 명을 상주 방에 앉힌다 (빈자리 있는 상주 방 → 없으면 상한 안에서 새 공개 방). 이미 앉아 있으면 그 방 */
    public synchronized Map<String,Object> seatResident(UUID agent,String name){
        UUID existing=membership.get(agent);
        if(existing!=null){BattleMatch old=rooms.get(existing);if(old!=null&&old.players.containsKey(agent)&&!old.member(agent).left&&!old.phase.equals("finished")){
            if(!old.resident)throw new ApiProblem(409,"ARENA_FULL","다른 경기방에 이미 앉아 있어요",Map.of("reason","SEATED_ELSEWHERE"));
            return residentView(old,agent);}leave(agent,existing);}
        refuseIfDraining();
        long now=System.currentTimeMillis();
        if(resting(agent,now))throw new ApiProblem(409,"ARENA_FULL","방금 한 판 하고 교대 쉬는 중이에요",Map.of("reason","RESTING"));
        simulatedResults.remove(agent);
        Map<String,Object> skill=agentSkill(agent);JsonNode look=agentLook(agent);
        BattleMatch r=rooms.values().stream().filter(v->{synchronized(v){return v.resident&&v.phase.equals("waiting")&&v.agentSeats()<RESIDENTS_PER_ROOM&&v.players.size()<8;}})
            .min(Comparator.comparingLong(v->v.created)).orElse(null);
        if(r==null){
            long open=rooms.values().stream().filter(v->v.resident&&!v.phase.equals("finished")).count();
            if(open>=residentRooms)throw new ApiProblem(409,"ARENA_FULL","상주 방이 이미 다 찼어요",Map.of("reason","ROOMS_FULL"));
            requireRoomCapacity(1);
            r=new BattleMatch(now,new Random());r.manualStart=true;r.gameMode="team";r.resident=true;r.fps=new BattleFpsBridge.Match("garden");
            rooms.put(r.id,r);
        }
        synchronized(r){r.seatAgent(agent,name,skill,look,now);membership.put(agent,r.id);return residentView(r,agent);}
    }

    /** 에이전트가 보는 자기 상주 방 상태 (없으면 null) */
    public Map<String,Object> residentState(UUID agent){
        UUID id=membership.get(agent);BattleMatch r=id==null?null:rooms.get(id);
        if(r==null)return simulatedResults.get(agent);
        synchronized(r){return r.resident&&r.players.containsKey(agent)?residentView(r,agent):null;}
    }

    private static Map<String,Object> residentView(BattleMatch r,UUID agent){
        BattleMatch.Fighter me=r.players.get(agent);
        Map<String,Object> v=new LinkedHashMap<>();
        v.put("roomId",r.id);v.put("phase",r.phase);v.put("resident",r.resident);
        v.put("players",r.players.values().stream().filter(p->!p.left).count());v.put("humans",r.humans());v.put("agents",r.agentSeats());
        v.put("alive",me!=null&&me.alive);v.put("placement",me==null?0:me.placement);v.put("kills",me==null?0:me.kills);
        v.put("skill",me==null?null:me.skill);
        return v;
    }

    /** 관리자: 상주 방 목록 (단계 · 사람 · 에이전트) */
    public List<Map<String,Object>> residentRooms(){
        return rooms.values().stream().filter(r->r.resident).sorted(Comparator.comparingLong(r->r.created)).map(r->{synchronized(r){
            Map<String,Object> m=new LinkedHashMap<>();m.put("roomId",r.id);m.put("phase",r.phase);m.put("humans",r.humans());m.put("agents",r.agentSeats());
            m.put("agentNames",r.players.values().stream().filter(p->p.agent&&!p.left).map(p->p.name).toList());m.put("created",r.created);return m;}}).toList();
    }
    private void requireAvailable(UUID player,UUID target){
        UUID existing=membership.get(player);if(existing==null||existing.equals(target))return;BattleMatch r=rooms.get(existing);
        if(r!=null&&r.players.containsKey(player)&&!r.member(player).left&&!r.phase.equals("finished"))throw new ApiProblem(409,"BATTLE_ALREADY_JOINED","현재 방에서 나간 뒤 다른 방에 참가해 주세요");
        leave(player,existing);
    }
    public synchronized Object practice(PlayerPrincipal me,JsonNode look){
        return practice(me,look,"normal");
    }
    public synchronized Object practice(PlayerPrincipal me,JsonNode look,String difficulty){return practice(me,look,difficulty,null);}
    /** companion: 같이 하는 섬 주민 이름 (첫 봇 이름, npc-play-friends 3) */
    public synchronized Object practice(PlayerPrincipal me,JsonNode look,String difficulty,String companion){
        return practice(me,look,difficulty,companion,null);
    }
    public synchronized Object practice(PlayerPrincipal me,JsonNode look,String difficulty,String companion,String fpsMap){
        BattleMatch.require(BattleLocomotion.RULES.path("difficulty").has(difficulty),"쉬움·보통·어려움 중 골라 주세요");
        refuseIfDraining();
        UUID existing=membership.get(me.playerId());if(existing!=null)leave(me.playerId(),existing);
        requireRoomCapacity(8);
        long now=System.currentTimeMillis();BattleMatch r=new BattleMatch(now,new Random());
        if(fpsMap!=null)r.fps=new BattleFpsBridge.Match(fpsMap);
        r.difficulty=difficulty;r.join(me.playerId(),me.nickname(),store.bank(me.playerId()),SurvivalService.cleanLook(look),now);r.addPracticeBots(now,companion);
        rooms.put(r.id,r);membership.put(me.playerId(),r.id);return addressed(r,r.view(me.playerId(),now,true));
    }
    public Object mine(UUID player){UUID id=membership.get(player);BattleMatch r=id==null?null:rooms.get(id);return r==null?null:addressed(r,r.view(player,System.currentTimeMillis(),true));}
    public synchronized void leave(UUID player,UUID expected){
        simulatedResults.remove(player);
        if(!membership.remove(player,expected))return;BattleMatch r=rooms.get(expected);
        if(r!=null)synchronized(r){freezeResult(r);r.leave(player,System.currentTimeMillis());}
        for(Connection c:new ArrayList<>(connections.values()))if(c.player.equals(player)&&c.room==r){connections.remove(c.socket.getId());outbound.closeConnection(c.socket,1000,"경기에서 나갔어요");}
    }
    public void attach(UUID id,PlayerPrincipal me,WebSocketSession raw){
        BattleMatch r=room(id);BattleMatch.require(id.equals(membership.get(me.playerId())),"먼저 매칭에 참가해 주세요");
        WebSocketSession socket=new ConcurrentWebSocketSessionDecorator(raw,500,512*1024);
        synchronized(r){BattleMatch.Fighter p=r.member(me.playerId());String old=p.socket;
            if(!outbound.register(socket))throw new IllegalStateException("Battle sender is unavailable");
            r.attach(me.playerId(),raw.getId(),System.currentTimeMillis());
            if(old!=null){Connection previous=connections.remove(old);if(previous!=null)outbound.closeConnection(previous.socket,4009,"다른 창에서 접속했어요");}
            connections.put(raw.getId(),new Connection(me.playerId(),r,socket));send(socket,BattleMatch.map("t","welcome","room",r.view(me.playerId(),System.currentTimeMillis(),true),"chatMessages",r.chatHistory(me.playerId())));
        }
    }
    public void detach(String socket){
        outbound.forget(socket);Connection c=connections.remove(socket);if(c==null)return;
        BattleMatch r=c.room;
        synchronized(r){
            r.detach(c.player,socket,System.currentTimeMillis());
            if(r.fpsStarting())org.slf4j.LoggerFactory.getLogger(BattleService.class).info("Battle socket detached while starting: room={} phase={} player={} graceMs={}",r.id,r.phase,c.player,BattleMatch.LOADING_RECONNECT_GRACE_MS);
        }
    }
    /** 버린 입력 수 (C-1). 직접 만든 테스트에서는 지표 없이 null */
    private io.micrometer.core.instrument.Counter inputDropped;
    /** tick 계측 (A-1): tick.lag/tick.time{game=battle} · room.tick.errors{game=battle} · room.count/players{game=battle}. 직접 만든 테스트에서는 NOOP */
    private com.ssafy.seoulisland.ops.RealtimeMeters.Tick tickMeter=com.ssafy.seoulisland.ops.RealtimeMeters.Tick.NOOP;
    private io.micrometer.core.instrument.Counter roomErrors;
    @Autowired(required=false) void realtimeMeters(com.ssafy.seoulisland.ops.RealtimeMeters meters){
        inputDropped=meters.battleInputDropped();
        tickMeter=meters.tick("battle",50,true);roomErrors=meters.roomErrors("battle");
        meters.rooms("battle",rooms::size,membership::size);
    }
    public void receive(String socket,JsonNode m){receive(socket,m,System.currentTimeMillis());}
    void receive(String socket,JsonNode m,long now){
        Connection c=connections.get(socket);if(c==null)return;
        if(!m.path("t").asText().equals("chat")){
            var verdict=c.budget.take(now);
            if(verdict!=InputBudget.Verdict.ACCEPT){
                if(inputDropped!=null)inputDropped.increment();
                if(verdict==InputBudget.Verdict.CLOSE&&connections.remove(socket,c)){
                    org.slf4j.LoggerFactory.getLogger(BattleService.class).warn("Battle socket closed for input flood: room={} player={}",c.room.id,c.player);
                    c.room.detach(c.player,socket,now);outbound.closeConnection(c.socket,1008,"입력이 너무 많아요");
                }
                return;
            }
        }
        if(m.path("t").asText().equals("leave")){leave(c.player,c.room.id);return;}
        if(m.path("t").asText().equals("chat")){chat(c,m.path("text").asText(""),now);return;}
        if(m.path("t").asText().equals("team")){changeTeam(c,m.path("team").asInt());return;}
        if(m.path("t").asText().equals("aiFill")){setAiFill(c,m.path("count").asInt(-1));return;}
        if(m.path("t").asText().equals("start"))fillAgents(c.room,c.player,now);
        synchronized(c.room){try{
            switch(m.path("t").asText()){
                case "input" -> {if(numericInput(m))c.room.input(c.player,m.path("seq").asLong(-1),SurvivalService.num(m,"x"),SurvivalService.num(m,"z"),SurvivalService.num(m,"yaw"),SurvivalService.num(m,"pitch"),m.path("fire").asBoolean(),m.path("sprint").asBoolean(),m.path("crouch").asBoolean(),m.path("aim").asBoolean(),m.path("autoAmmo").asBoolean(),m.path("prone").asBoolean(),m.path("cancelFire").asBoolean(),now);}
                case "start" -> {BattleMatch.require(c.player.equals(c.room.host),"방장만 시작할 수 있어요");start(c.room,now).whenComplete((ignored,error)->{if(error!=null)startDenied(c);});}
                case "ready" -> c.room.ready(c.player,m.path("ready").asBoolean());
                case "load-failed" -> {if(c.room.fps!=null&&c.room.fps.loadingId.equals(m.path("loadingId").asText())&&Set.of("loading","countdown").contains(c.room.phase)){
                    if(!c.room.fps.loadingFailed){c.room.fps.failReason="client-load-failed:"+c.player;org.slf4j.LoggerFactory.getLogger(BattleService.class).warn("Battle load-failed from client: room={} phase={} player={}",c.room.id,c.room.phase,c.player);}
                    c.room.fps.loadingFailed=true;}}
                case "action" -> c.room.action(c.player,m.path("kind").asText(),m.path("target").asInt(-1),m.path("token").asText(""),m.path("choice").asText(""),now);
                case "roster" -> send(c.socket,BattleMatch.map("t","roster","room",c.room.view(c.player,now,true)));
                default -> {}
            }
        }catch(IllegalArgumentException ex){send(c.socket,BattleMatch.map("t","denied","message",ex.getMessage()));}}
    }
    /** 숫자 칸에 문자열 · null(JS 의 NaN 은 null 로 간다) · 객체가 오면 그 입력은 통째로 버린다 (C-5). 빠진 칸은 예전처럼 0 */
    static boolean numericInput(JsonNode m){
        for(String key:new String[]{"x","z","yaw","pitch"}){JsonNode v=m.get(key);if(v!=null&&!v.isNumber())return false;}
        return true;
    }
    private synchronized void changeTeam(Connection connection,int team){
        synchronized(connection.room){try{
            BattleMatch.require(team==1||team==2,"1팀 또는 2팀을 골라 주세요");
            if(connection.room.member(connection.player).team!=team){
                if(!BattleCapacityPolicy.canChangeTeam(rooms.values(),connection.room,connection.player,team))throw busy();
                if(!BattleCapacityPolicy.canChangeTeam(rooms.values(),connection.room,connection.player,team,envelope()))throw full(true);
            }
            connection.room.team(connection.player,team);
        }catch(IllegalArgumentException|ApiProblem ex){send(connection.socket,BattleMatch.map("t","denied","message",ex.getMessage()));}}
    }
    private void chat(Connection sender,String value,long now){
        BattleMatch.ChatDraft draft;
        synchronized(sender.room){try{
            draft=sender.room.beginChat(sender.player,value,now,chatModeration.spamGuard());if(draft==null)return;
        }catch(IllegalArgumentException ex){send(sender.socket,BattleMatch.map("t","denied","message",ex.getMessage()));return;}}
        var moderated=chatModeration.moderate(sender.player,sender.player.toString(),draft.name(),"battle:"+sender.room.id,draft.text(),now);
        if(moderated.refusal()!=null){send(sender.socket,BattleMatch.map("t","muted","message",moderated.refusal()));return;}
        Map<String,Object> message;List<Connection> recipients;
        synchronized(sender.room){message=sender.room.finishChat(draft,moderated.text(),now);if(message==null)return;recipients=connections.values().stream().filter(connection->connection.room==sender.room&&sender.room.chatVisible(message,sender.room.member(connection.player))).toList();}
        Map<String,Object> packet=new LinkedHashMap<>();packet.put("t","chat");packet.putAll(message);for(Connection recipient:recipients)send(recipient.socket,packet);
    }
    CompletableFuture<Void> start(BattleMatch r,long now){
        synchronized(r){
            BattleMatch.require(!closing&&rooms.get(r.id)==r,"경기방이 종료됐어요");
            Lifecycle state=lifecycles.computeIfAbsent(r.id,id->new Lifecycle());
            if(state.start!=null)return state.start.completion;
            BattleMatch.require(!state.abortRequired&&state.inFlight==null,"이전 시작 취소를 저장하고 있어요. 잠시 후 다시 시도해 주세요");
            BattleMatch.require(r.canStart(),r.startReason());
            if(r.practice){r.start(now);return CompletableFuture.completedFuture(null);}
            StartAttempt attempt=new StartAttempt(BattleStore.startOf(r),r.rosterVersion);
            state.start=attempt;state.inFlight=attempt;
            try{persistence.execute(()->persistStart(r,state,attempt));}
            catch(RejectedExecutionException ex){state.inFlight=null;state.start=null;attempt.completion.completeExceptionally(ex);}
            return attempt.completion;
        }
    }
    private boolean validStart(BattleMatch r,Lifecycle state,StartAttempt attempt){
        return !closing&&rooms.get(r.id)==r&&state.start==attempt&&!attempt.cancelled&&r.rosterVersion==attempt.revision&&r.canStart();
    }
    private void persistStart(BattleMatch r,Lifecycle state,StartAttempt attempt){
        try{store.startedSnapshot(attempt.snapshot);}
        catch(Exception ex){
            synchronized(r){if(state.inFlight==attempt)state.inFlight=null;if(state.start==attempt)state.start=null;attempt.completion.completeExceptionally(ex);}
            persistenceFailure(r,ex);return;
        }
        AbortAttempt abort=null;
        synchronized(r){
            if(state.inFlight==attempt)state.inFlight=null;
            attempt.committed=true;
            if(!validStart(r,state,attempt)){
                attempt.cancelled=true;state.abortRequired=true;
                abort=new AbortAttempt(r.id,abortReason(r));state.inFlight=abort;
            }
        }
        // Compensation stays in this worker task so shutdown cannot reject it after a start commits.
        if(abort!=null)persistAbort(r,state,abort);
    }
    private void activateStart(BattleMatch r,Lifecycle state,long now){
        StartAttempt attempt=state.start;
        if(attempt==null||!attempt.committed||state.inFlight!=null)return;
        if(!validStart(r,state,attempt)||expiredWaiting(r,now)){
            attempt.cancelled=true;state.abortRequired=true;submitAbort(r,state);return;
        }
        r.start(now);state.start=null;attempt.completion.complete(null);
    }
    private void submitAbort(BattleMatch r,Lifecycle state){
        if(state.inFlight!=null||!state.abortRequired)return;
        AbortAttempt attempt=new AbortAttempt(r.id,abortReason(r));state.inFlight=attempt;
        try{persistence.execute(()->persistAbort(r,state,attempt));}
        catch(RejectedExecutionException ex){state.inFlight=null;persistenceFailure(r,ex);}
    }
    /** 중단 기록 때 남길 끝난 이유: 사람이 전부 나간 판은 all_left (D-4), 서버 종료(close) 중이면 server_stop, 아니면 카운트다운 취소 */
    private String abortReason(BattleMatch r){return aborted(r)?r.endReason:closing?BattleStore.SERVER_STOP:BattleStore.COUNTDOWN_CANCEL;}
    /** H3 (D-4): 사람이 전부 나가 끝난 일반 판. 결과 · 경험치 없이 aborted 로만 남긴다 */
    private static boolean aborted(BattleMatch r){return r.phase.equals("finished")&&(BattleStore.ALL_LEFT.equals(r.endReason)||BattleStore.SERVER_STOP.equals(r.endReason));}
    private void persistAbort(BattleMatch r,Lifecycle state,AbortAttempt attempt){
        try{
            store.aborted(attempt.id(),attempt.reason());
            synchronized(r){
                if(state.inFlight!=attempt)return;
                state.inFlight=null;state.abortRequired=false;
                StartAttempt start=state.start;state.start=null;
                if(start!=null)start.completion.complete(null);
            }
        }catch(Exception ex){synchronized(r){if(state.inFlight==attempt)state.inFlight=null;}persistenceFailure(r,ex);}
    }
    /** 봇 연습 경기 사람 결과 (스토리 여권 · 5막 판정용). 실패해도 경기 흐름은 막지 않는다 */
    private void savePractice(BattleMatch r){
        BattleStore.PracticeResult snapshot=BattleStore.practiceResultOf(r);
        if(snapshot.rows().isEmpty()||closing)return;
        try{persistence.execute(()->{try{store.practiceFinished(snapshot);}catch(Exception ex){persistenceFailure(r,ex);}});}
        catch(java.util.concurrent.RejectedExecutionException ex){persistenceFailure(r,ex);}
    }
    /**
     * D-3 · D-3b: 끝난 판의 결과는 끝난 순간 그대로 고정한다. 끝난 뒤 나가기(H2, left=true) · 30초 만료가
     * 저장 전에 와도 저장 결과 · 경험치가 바뀌지 않게, leave 와 다음 tick 전에 먼저 스냅샷을 잡는다. 방 잠금 안에서만 부른다.
     */
    private void freezeResult(BattleMatch r){if(r.phase.equals("finished")&&rooms.get(r.id)==r)freezeResult(r,lifecycles.computeIfAbsent(r.id,id->new Lifecycle()));}
    private static void freezeResult(BattleMatch r,Lifecycle state){
        if(state.result==null&&!r.practice&&r.phase.equals("finished")&&r.adminEnd==null&&!aborted(r))state.result=BattleStore.resultOf(r);
    }
    /** 끝난 판의 에이전트 성적 → 게임별 숙련도 (실패해도 대전 기록 저장은 그대로) */
    private void observeAgents(BattleStore.Result snapshot,java.util.Set<UUID> agentIds){
        if(agentIds.isEmpty()||skills==null||skills.getIfAvailable()==null)return;
        try{
            var rows=snapshot.rows().stream().filter(x->agentIds.contains(x.playerId())).map(x->new com.ssafy.seoulisland.agent.AgentGameSkill.BattleRow(
                x.playerId(),x.placement(),x.kills(),x.damage(),x.survived(),x.left(),x.engaged())).toList();
            skills.getIfAvailable().observeBattle(rows,snapshot.rows().size(),snapshot.elapsedSeconds());
        }catch(RuntimeException ex){org.slf4j.LoggerFactory.getLogger(BattleService.class).warn("agent skill update failed: {}",ex.toString());}
    }
    private void saveResult(BattleMatch r,Lifecycle state){
        if(state.result==null)state.result=BattleStore.resultOf(r);
        if(state.inFlight!=null||state.start!=null||state.abortRequired||closing||recorded.contains(r.id))return;
        CompletableFuture<Void> attempt=new CompletableFuture<>();
        state.inFlight=attempt;saving.put(r.id,attempt);
        BattleStore.Result snapshot=state.result;
        java.util.Set<UUID> agentIds=r.agentIds();
        try{persistence.execute(()->{
            try{
                store.finishedSnapshot(snapshot);
                observeAgents(snapshot,agentIds);
                synchronized(r){
                    if(rooms.get(r.id)==r)recorded.add(r.id);
                    if(state.inFlight==attempt)state.inFlight=null;
                    attempt.complete(null);saving.remove(r.id,attempt);
                }
            }catch(Exception ex){
                synchronized(r){if(state.inFlight==attempt)state.inFlight=null;saving.remove(r.id,attempt);attempt.completeExceptionally(ex);}
                persistenceFailure(r,ex);
            }
        });}catch(RejectedExecutionException ex){state.inFlight=null;saving.remove(r.id,attempt);attempt.completeExceptionally(ex);persistenceFailure(r,ex);}
    }
    private void startDenied(Connection c){
        synchronized(c.room){if(!closing&&rooms.get(c.room.id)==c.room&&connections.get(c.socket.getId())==c)send(c.socket,BattleMatch.map("t","denied","message","경기 시작을 저장하지 못했어요. 다시 시도해 주세요"));}
    }
    private static void persistenceFailure(BattleMatch r,Exception ex){org.slf4j.LoggerFactory.getLogger(BattleService.class).warn("Battle room {} persistence failed",r.id,ex);}
    /** 10분 넘게 시작하지 않은 대기실은 닫는다. 상주 방은 사람을 기다리는 방이라 닫지 않는다 */
    private static boolean expiredWaiting(BattleMatch r,long now){return !r.resident&&r.phase.equals("waiting")&&now-r.created>600_000;}
    @Scheduled(fixedRate=50, scheduler=com.ssafy.seoulisland.ops.TickSchedulers.GAME_TICKS)
    public void tick(){long started=tickMeter.begin();try{tickAt(System.currentTimeMillis());}finally{tickMeter.end(started);}}
    void tickAt(long now){
        if(closing)return;
        for(BattleMatch r:rooms.values())synchronized(r){
            long tickStarted=System.nanoTime();
            try {
                Lifecycle state=lifecycles.computeIfAbsent(r.id,id->new Lifecycle());
                if(state.adminAuditPending)submitAdminAudit(r,state);
                if(state.abortRequired)submitAbort(r,state);
                else activateStart(r,state,now);
                if(state.start==null&&!state.abortRequired&&state.inFlight==null&&!expiredWaiting(r,now)&&r.practice&&r.canStart())start(r,now);
                residentTimer(r,state,now);
                freezeResult(r,state);
                String previous=r.phase;r.tick(now);
                if(r.fps!=null&&Set.of("loading","countdown","playing").contains(r.phase))fpsBridge.poll(r,now);
                if(Set.of("loading","countdown").contains(previous)&&r.phase.equals("waiting")){
                    org.slf4j.LoggerFactory.getLogger(BattleService.class).warn("Battle start cancelled back to waiting: room={} phase={} reason={} resident={}",r.id,previous,r.cancelReason==null?"countdown-roster":r.cancelReason,r.resident);
                    r.cancelReason=null;
                    if(r.fps!=null)fpsBridge.reset(r);
                    if(!r.practice){state.abortRequired=true;submitAbort(r,state);}
                }
                // 연습 경기는 사람 순위가 정해지면(모두 탈락 · 나감 또는 경기 끝) 바로 남긴다 — 탈락 뒤 나가도 기록이 남게
                boolean practiceRanked=r.practice&&r.phase.equals("playing")&&r.players.values().stream().filter(p->!p.bot)
                    .allMatch(p->r.fps==null?!p.alive||p.left:!p.alive&&p.placement>0&&!p.left);
                if(r.practice&&r.adminEnd==null&&!recorded.contains(r.id)&&(r.phase.equals("finished")||practiceRanked)){recorded.add(r.id);if(!aborted(r))savePractice(r);}
                // D-4: 사람이 전부 나간 판은 saveResult 대신 aborted · all_left (persistence 스레드, 한 번만)
                if(!r.practice&&aborted(r)&&r.adminEnd==null&&!state.allLeftRequested){state.allLeftRequested=true;state.abortRequired=true;submitAbort(r,state);}
                // H4: 관리자가 끝낸 판은 결과 · 경험치를 저장하지 않는다 (finishedSnapshot 0번)
                if(r.phase.equals("finished")&&r.adminEnd==null&&!aborted(r)&&!recorded.contains(r.id))saveResult(r,state);
                if(now-r.lastBroadcast>=100){
                    // Keep the 100ms phase: 50ms scheduler jitter must not turn every 99ms gap
                    // into a 150ms send. After a stall send one current state, never a burst.
                    r.lastBroadcast+=(now-r.lastBroadcast)/100*100;
                    for(Connection c:connections.values())if(c.room==r)send(c.socket,BattleMatch.map("t","state","room",r.view(c.player,now,false),"resultSaved",resultSaved(r)));
                }
                // 사람이 다 나간 보통 대기실: 채우기 에이전트도 내보내 방이 닫히게
                if(!r.resident&&!r.practice&&r.phase.equals("waiting")&&r.humans()==0&&r.agentSeats()>0)r.players.values().removeIf(p->p.agent);
                // 끝난 판의 채우기 에이전트는 바로 다른 방에 앉을 수 있게 풀어 준다
                boolean over=r.phase.equals("finished");
                membership.entrySet().removeIf(e->e.getValue().equals(r.id)&&(!r.players.containsKey(e.getKey())||r.players.get(e.getKey()).left||over&&r.players.get(e.getKey()).fill));
                // A-3 6단계: 강제 종료 기록이 저장되면 60초 기다리지 않고 바로 정리
                boolean adminSettled=r.adminEnd!=null&&state.adminAuditSaved.isDone();
                boolean emptyPractice=r.practice&&(r.fps==null||!r.phase.equals("playing"))&&r.players.values().stream().noneMatch(p->!p.bot&&!p.left);
                if(r.players.isEmpty()||emptyPractice||(r.phase.equals("finished")&&recorded.contains(r.id)&&now-r.finishedAt>(r.fps==null?60_000:300_000))||adminSettled||(aborted(r)&&state.allLeftRequested)||expiredWaiting(r,now)){
                    if(state.start!=null){state.start.cancelled=true;if(state.start.committed){state.abortRequired=true;submitAbort(r,state);}}
                    if(state.start!=null||state.inFlight!=null||state.abortRequired||r.phase.equals("finished")&&!recorded.contains(r.id)&&!aborted(r))continue;
                    if(r.adminEnd!=null&&!adminSettled)continue;
                    if(r.fps!=null&&fpsBridge!=null)fpsBridge.release(r);
                    rooms.remove(r.id);recorded.remove(r.id);for(UUID p:r.players.keySet())membership.remove(p,r.id);
                    lifecycles.remove(r.id,state);
                    for(Connection c:new ArrayList<>(connections.values()))if(c.room==r){connections.remove(c.socket.getId());outbound.closeConnection(c.socket,1000,"경기방이 종료됐어요");}
                }
            } catch(Exception ex) {
                // A failed result transaction remains pending and is retried without awarding currency.
                if(roomErrors!=null)roomErrors.increment();
                org.slf4j.LoggerFactory.getLogger(BattleService.class).warn("Battle room {} persistence/tick failed",r.id,ex);
            } finally {
                r.tickMeasured(System.nanoTime()-tickStarted,now);
            }
        }
    }
    // ---- 관리자 (5번 추가할 일 1장): 목록 · 상세 · 강제 종료. DB 는 부르지 않는다 (강제 종료 기록은 persistence 스레드) ----

    /** 강제 종료 소켓 닫힘 문구 (1000 = 프론트 RoomSocket.ROOM_CLOSE_FINAL, 다시 붙지 않음) */
    public static final String ADMIN_END_CLOSE="운영자가 경기를 종료했어요";
    public static final int ADMIN_REASON_MAX=200;
    /** 강제 종료 결과. auditSaved = 감사 로그 · 경기 행 저장이 3초 안에 끝났는지 (아니면 계속 재시도) */
    public record AdminEndResult(boolean ended,boolean alreadyEnded,String phaseBefore,UUID auditId,boolean auditSaved) {
        public Map<String,Object> view(){return BattleMatch.map("ended",ended,"alreadyEnded",alreadyEnded,"phaseBefore",phaseBefore,"auditId",auditId,"auditSaved",auditSaved);}
    }
    /** 강제 종료 사유: 앞뒤 공백을 뺀 뒤 2~200자(코드포인트) · 제어 문자 없음. 아니면 400 ADMIN_REASON_REQUIRED */
    public static String requireAdminReason(String raw){
        String reason=raw==null?"":raw.strip();int n=reason.codePointCount(0,reason.length());
        if(n<2||n>ADMIN_REASON_MAX||reason.codePoints().anyMatch(Character::isISOControl))
            throw new ApiProblem(400,"ADMIN_REASON_REQUIRED","강제 종료 사유를 2~200자로 적어 주세요");
        return reason;
    }
    /** 이 프로세스 색 (blue · green · 없으면 "") */
    public String adminNode(){return drain==null?"":drain.color();}
    private boolean resultSaved(BattleMatch r){return !r.practice&&r.adminEnd==null&&recorded.contains(r.id);}
    /** 진행 중 방 목록 (만든 순). 방마다 잠깐 잠그고 복사만 */
    public List<Map<String,Object>> adminList(long now){
        List<BattleMatch> list=new ArrayList<>(rooms.values());list.sort(Comparator.comparingLong(r->r.created));
        List<Map<String,Object>> out=new ArrayList<>(list.size());String node=adminNode();
        for(BattleMatch r:list)synchronized(r){if(rooms.get(r.id)==r)out.add(r.adminSummary(now,node,resultSaved(r)));}
        return out;
    }
    /** 방 하나 상세. 없으면 404 BATTLE_ROOM_NOT_FOUND */
    public Map<String,Object> adminDetail(UUID id,long now){
        BattleMatch r=room(id);
        synchronized(r){if(rooms.get(id)!=r)throw new ApiProblem(404,"BATTLE_ROOM_NOT_FOUND","경기방이 없어요");return r.adminDetail(now,adminNode(),resultSaved(r));}
    }
    /**
     * 강제 종료 (A-3). 방 잠금(tick 과 같은 잠금) 안에서 한 번만 정한다: 이미 강제 종료 → 처음 결과 그대로 (alreadyEnded),
     * 자연 종료가 먼저 → 409. 보상 없음 (tickAt 이 adminEnd 면 saveResult · savePractice 를 건너뜀).
     * 관리자 id · 사유 · IP · 요청 id 는 main 이 세션 · 요청에서 채운 값이다.
     */
    public AdminEndResult adminEnd(UUID id,UUID admin,String reason,String ip,String requestId,long now){
        String cleaned=requireAdminReason(reason);
        if(admin==null)throw new ApiProblem(400,"INVALID_REQUEST","관리자 정보가 없어요");
        BattleMatch r=room(id);CompletableFuture<Void> saved;AdminEndResult result;
        synchronized(r){
            if(rooms.get(id)!=r)throw new ApiProblem(404,"BATTLE_ROOM_NOT_FOUND","경기방이 없어요");
            Lifecycle state=lifecycles.computeIfAbsent(r.id,k->new Lifecycle());saved=state.adminAuditSaved;
            if(r.adminEnd!=null)result=new AdminEndResult(true,true,r.adminEnd.phaseBefore(),r.adminEnd.auditId(),false);
            else{
                if(r.phase.equals("finished"))throw new ApiProblem(409,"BATTLE_ALREADY_FINISHED","이미 끝난 경기예요. 결과는 그대로 둡니다");
                String before=r.phase;UUID auditId=UUID.randomUUID();Map<String,Object> payload=adminPayload(r,before);
                r.adminEnd=new BattleMatch.AdminEnd(admin,cleaned,now,before,auditId);r.endReason="admin";r.phase="finished";r.finishedAt=now;
                for(BattleMatch.Fighter p:r.players.values())BattleMatch.stop(p);
                r.clearBullets();r.rosterVersion++;
                // 시작 저장 중이면 기존 장치(validStart 가 canStart()==false 를 보고 취소 · aborted)에 맡긴다
                if(state.start!=null){state.start.cancelled=true;if(state.start.committed)state.abortRequired=true;}
                state.adminAudit=new BattleStore.AdminEndRecord(r.id,admin,cleaned,clip(ip),clip(requestId),payload,auditId,!r.practice);
                state.adminAuditPending=true;submitAdminAudit(r,state);
                closeForAdmin(r,now);
                result=new AdminEndResult(true,false,before,auditId,false);
            }
        }
        boolean ok;
        try{saved.get(3,TimeUnit.SECONDS);ok=true;}
        catch(InterruptedException ex){Thread.currentThread().interrupt();ok=false;}
        catch(Exception ex){ok=false;}
        return new AdminEndResult(result.ended(),result.alreadyEnded(),result.phaseBefore(),result.auditId(),ok);
    }
    private static String clip(String value){return value==null||value.isBlank()?null:value.length()>64?value.substring(0,64):value;}
    private static Map<String,Object> adminPayload(BattleMatch r,String phaseBefore){
        int humans=0,bots=0;List<UUID> players=new ArrayList<>();
        for(BattleMatch.Fighter p:r.players.values())if(p.bot)bots++;else{humans++;players.add(p.id);}
        return BattleMatch.map("phaseBefore",phaseBefore,"practice",r.practice,"gameMode",r.gameMode,"humans",humans,"bots",bots,"elapsedSec",r.elapsed,"players",players);
    }
    /** 방 잠금 안: 마지막 state (aborted · admin · 저장 안 됨) 를 보낸 뒤 1000 으로 닫고 membership 을 지운다 (바로 다시 매칭 가능) */
    private void closeForAdmin(BattleMatch r,long now){
        for(Connection c:new ArrayList<>(connections.values()))if(c.room==r){
            try{send(c.socket,BattleMatch.map("t","state","room",r.view(c.player,now,false),"resultSaved",false,"aborted",true,"endReason","admin"));}
            catch(RuntimeException ignored){/* 마지막 화면은 못 보내도 닫기는 한다 */}
            connections.remove(c.socket.getId(),c);outbound.closeAfterSent(c.socket,1000,ADMIN_END_CLOSE);
        }
        membership.entrySet().removeIf(e->e.getValue().equals(r.id));
    }
    private void submitAdminAudit(BattleMatch r,Lifecycle state){
        if(!state.adminAuditPending||state.adminAuditInFlight||state.adminAudit==null)return;
        BattleStore.AdminEndRecord record=state.adminAudit;state.adminAuditPending=false;state.adminAuditInFlight=true;
        try{persistence.execute(()->persistAdminAudit(r,state,record));}
        catch(RejectedExecutionException ex){state.adminAuditInFlight=false;state.adminAuditPending=true;persistenceFailure(r,ex);}
    }
    private void persistAdminAudit(BattleMatch r,Lifecycle state,BattleStore.AdminEndRecord record){
        try{
            store.adminEnded(record);
            synchronized(r){state.adminAuditInFlight=false;if(rooms.get(r.id)==r)recorded.add(r.id);state.adminAuditSaved.complete(null);}
        }catch(Exception ex){
            synchronized(r){state.adminAuditInFlight=false;state.adminAuditPending=true;}
            persistenceFailure(r,ex);
        }
    }
    private void send(WebSocketSession socket,Object value){
        // Serialize the captured view under its existing room lock, preserving mutable view data
        // and the order of event-bearing welcome/roster/state packets. Only network I/O is async.
        try{outbound.send(socket,mapper.writeValueAsString(value));}
        catch(Exception ex){outbound.fail(socket,ex);}
    }
}
