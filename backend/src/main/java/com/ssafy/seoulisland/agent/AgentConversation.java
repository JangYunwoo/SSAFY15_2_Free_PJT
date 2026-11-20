package com.ssafy.seoulisland.agent;

import java.util.*;
import java.util.concurrent.*;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;
import org.springframework.jdbc.core.simple.JdbcClient;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.island.Island.ConversationResident;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.stairs.StairsRelayService;
import com.ssafy.seoulisland.racing.league.RacingRoomService;
import com.ssafy.seoulisland.property.PropertyVisits;
import tools.jackson.databind.json.JsonMapper;

/** Ephemeral explicitly addressed public conversation. It cannot execute game actions. */
@Service
public class AgentConversation {
    static final double RANGE = 12;
    static final long TTL = 10 * 60_000;
    /** Replies appear 5-10 s after the user's own line (or as soon as they are ready, if slower). */
    @org.springframework.beans.factory.annotation.Value("${app.agents.conversation.reply-delay-min-ms:5000}") private long replyDelayMinMs;
    @org.springframework.beans.factory.annotation.Value("${app.agents.conversation.reply-delay-max-ms:10000}") private long replyDelayMaxMs;
    /** Turns one user may have waiting for an answer at once; more is a flood, not a conversation. */
    static final int MAX_PENDING_TURNS=6;
    static final long ORDER_GAP_MS=400, TURN_WAIT_SECONDS=75, SELF_NAME_FOLLOWUP_MS=60_000;
    /**
     * Safety net for a user who leaves the tab without a goodbye, so a called resident is not held forever.
     * Standing still or not talking never ends a conversation (live demo: the resident stays until the goodbye,
     * a newer caller or a real disconnect). Only a tab hidden (💤 AWAY) this long ends it.
     */
    static final long SAFETY_AWAY_END_MS=30*60_000;
    /** Movement smaller than this (metres) is not activity. */
    static final double SAFETY_MOVE_M=0.5;
    /**
     * Upper bound for producing one reply once its turn starts (model slot wait + model attempts). Past it the resident
     * answers with a short natural line instead of an error, so the next message in the queue goes on.
     */
    static final long TURN_BUDGET_MS=25_000, MODEL_SLOT_WAIT_MS=5_000;
    /** Residents always speak politely to users, whatever the relationship (live demo requirement). */
    static final boolean POLITE=true;
    /** A user whose resident was taken over by a newer caller → that resident's name (their screen is told once). */
    private final Map<UUID,String> handedOff=new ConcurrentHashMap<>();
    private final Island island;
    private final AgentAccounts accounts;
    private final AgentChatTurns turns;
    private final PropertyVisits visits;
    private final AgentConversationModel model;
    private final JdbcClient db;
    private final JsonMapper json;
    private final AgentConversationKnowledge knowledge;
    private final AgentInteractions interactions;
    /** 시연용 나현은 실제 게임방 안에서는 서버 자동 주자로 참가한다. */
    private ObjectProvider<StairsRelayService> stairs;
    private ObjectProvider<RacingRoomService> racingRooms;
    @org.springframework.beans.factory.annotation.Autowired(required=false) void stairs(ObjectProvider<StairsRelayService> value){stairs=value;}
    @org.springframework.beans.factory.annotation.Autowired(required=false) void racingRooms(ObjectProvider<RacingRoomService> value){racingRooms=value;}
    private AgentDemoDialogue demoDialogue;
    @org.springframework.beans.factory.annotation.Autowired(required=false)
    void demoDialogue(AgentDemoDialogue value){demoDialogue=value;}
    private boolean demo(){return demoDialogue!=null && demoDialogue.enabled();}
    /** 시연 인터뷰: 설정된 오퍼레이터 → 나현 대화에만 확정 대사 · 행동 (AgentDemoInterview, 기본 꺼짐). */
    private AgentDemoInterview interview;
    @org.springframework.beans.factory.annotation.Autowired(required=false)
    void interview(AgentDemoInterview value){interview=value;}
    boolean interviewApplies(UUID user,UUID agent){return interview!=null && interview.applies(user,agent);}
    /** 서버가 확인한 오퍼레이터인가 (닉네임이 아니라 설정된 플레이어 ID). */
    public boolean interviewOperator(UUID user){return interview!=null && interview.operator(user);}
    /** Residents invited to a stairs game (4-1): busy for others, and the owner's conversation survives the game. */
    private AgentStairsHolds holds=new AgentStairsHolds();
    @org.springframework.beans.factory.annotation.Autowired(required=false) void stairsHolds(AgentStairsHolds value){if(value!=null)holds=value;}
    /**
     * 더블클릭 동행 (2026-11-19 핫픽스): 모든 유저가 아무 AI 주민이나 더블클릭하면 말 없이 따라온다 (대답 · LLM 없음).
     * 끄면(AGENT_FOLLOW_ENABLED=false) 예전처럼 시연 계정만 나현과 동행하고, 나머지는 AI 대화로 돌아간다.
     * 주민 1명은 유저 1명만 따라가고, 섬 전체 동행 수는 followMaxActive 를 넘지 않는다.
     */
    @org.springframework.beans.factory.annotation.Value("${app.agents.follow.enabled:true}") boolean followEnabled=true;
    @org.springframework.beans.factory.annotation.Value("${app.agents.follow.max-active:50}") int followMaxActive=50;
    public boolean followEnabled(){return followEnabled;}
    /** The user may stay in the 63-building game room this long, choosing residents, before the conversation ends as usual. */
    static final long STAIRS_PICK_MS=3*60_000;
    static final String STAIRS_PLACE="mini:stairsrelay";
    private final Map<UUID,Session> sessions = new LinkedHashMap<>();
    private final Map<UUID,Long> lastTurn = new HashMap<>();
    private final Semaphore modelSlot = new Semaphore(2,true);
    // Real work (model, memory, interaction) runs here in per-session order; the artificial delay never holds a thread.
    private final ExecutorService turnWorkers = Executors.newFixedThreadPool(8, daemon("agent-conversation-turn"));
    private final ScheduledExecutorService replyClock = Executors.newSingleThreadScheduledExecutor(daemon("agent-conversation-reply"));
    private static ThreadFactory daemon(String name){
        var count=new java.util.concurrent.atomic.AtomicInteger();
        return r->{Thread t=new Thread(r,name+"-"+count.incrementAndGet());t.setDaemon(true);return t;};
    }
    @jakarta.annotation.PreDestroy void stopWorkers(){turnWorkers.shutdownNow();replyClock.shutdownNow();}
    private static final org.slf4j.Logger log=org.slf4j.LoggerFactory.getLogger(AgentConversation.class);
    static final class Session {
        UUID id=UUID.randomUUID();
        /** 만든 때 (시연: 이 뒤에 들은 말에만 답한다 — 따라오기 전에 한 말에 늦게 답하지 않게) */
        final long born=System.currentTimeMillis();
        UUID agent;
        String userConnection, agentConnection, place;
        long touched=System.currentTimeMillis();
        /** Last time the user spoke to this resident or moved (safety net); lastX/lastZ/lastPlace are where they stood then. */
        long activeAt=System.currentTimeMillis();
        double lastX=Double.NaN,lastZ=Double.NaN;
        String lastPlace;
        int variant;
        CompletableFuture<?> chain=CompletableFuture.completedFuture(null);
        final Set<UUID> inflight=new HashSet<>();
        final LinkedHashMap<UUID,Long> spoken=new LinkedHashMap<>();
        long lastReplyAt, selfNameAt;
        boolean destinationQuestion,confirmFollow;
        boolean vehicleRoleQuestion;
        String vehicleRole;
        boolean homeQuestion;
        UUID homeOwner;
        long questionAt;
        /** Last automatic re-call after a failed call or follow (RECALL_GAP_MS apart). */
        long recallAt;
        /** Home visit: when the user and the resident stopped being in one place (one already inside / outside), 0 when together. */
        long apartSince;
        /** When the conversation came out of a visited home with the user (the resident's call may briefly be unavailable then). */
        long homeLeftAt;
        /** When the user went into the 63-building game room (0 when not there): they may invite this resident from there. */
        long stairsSince;
        /** The ride (car) plan whose end already started a quiet re-call. */
        Object rideEnded;
        /** 시연: "같이 타자" 를 걷는 중에 들음 → 이때부터 RIDE_WANT_MS 안에 유저가 자기 차를 몰면 그 차에 탐 (한 번만). 0 = 없음 */
        long rideWanted;
        /** 시연: 유저가 자기 차를 몰기 시작한 시각 (0 = 안 몲) · 그 운전에서 이미 타러 갔는지 */
        long drivingSince; boolean autoRideAsked;
        /** 시연: 진행자가 미니게임(mini:*)에 들어갔음 → 섬으로 돌아오면 나현은 인사하고 낚시 자리로 (3차) */
        boolean demoInGame;
        /** 시연: "같이 타지 마" · "그만" 을 들음 → 다시 "같이 타자" 할 때까지 저절로 타지 않음 */
        boolean rideRefused;
        List<String> recent=new ArrayList<>();
        LinkedHashMap<UUID,Map<String,Object>> replies=new LinkedHashMap<>();
        Set<UUID> processed=new HashSet<>();
        boolean scripted;
        /** 더블클릭 동행: 대답하지 않고 따라오기만 (시연 나현 대본 동행은 false) */
        boolean quiet;
        /** 시연 인터뷰: 출발 요청 전이라 주민을 부르지(따라오게 하지) 않고 말로만 답한다 */
        boolean holdOff;
        /** 시연 인터뷰: 이번 운전에서 동승 요청을 시작했다 → 다음 keepalive 가 오퍼레이터 화면에 한 번 알린다 */
    }
    public AgentConversation(Island island, AgentAccounts accounts, AgentChatTurns turns, PropertyVisits visits,
            AgentConversationModel model, JdbcClient db, JsonMapper json, AgentConversationKnowledge knowledge,AgentInteractions interactions) {
        this.island=island;this.accounts=accounts;this.turns=turns;this.visits=visits;this.model=model;this.db=db;this.json=json;this.knowledge=knowledge;this.interactions=interactions;
        island.onChatHeard(this::heardIslandChat);
        // 2026-11-20: 나현(시연 주민)을 뺀 AI 주민의 말은 머리 위 말풍선 없이 채팅 기록에만 (모든 화면)
        island.quietBubbles(id->accounts.isAgent(id) && !id.equals(interview!=null && interview.active()?interview.agent():null));
    }
    /** 시연 주민이 섬 채팅의 정해진 질문에 답하기까지의 간격 (진행자 말이 먼저 보이게) */
    static final long DEMO_ANSWER_DELAY_MS=1300;
    /** 시연 NPC 종빈 · 현민 (서버 하드코딩 NPC, demo/DemoTrio). 없으면 나현만. */
    private com.ssafy.seoulisland.demo.DemoTrio trio;
    @org.springframework.beans.factory.annotation.Autowired(required=false) void trio(com.ssafy.seoulisland.demo.DemoTrio value){trio=value;if(value!=null)value.watch(this::demoGameCheck);}
    /** 시연이 끝나 조용히 닫힌 진행자 (다음 연결 확인에 안내 없이 DEMO_ENDED) */
    private final Set<UUID> demoEnded=ConcurrentHashMap.newKeySet();
    /**
     * 2026-11-20 3차: 진행자가 미니게임을 마치고 섬으로 돌아오면 따라오던 나현은 동행을 끝내고(인사) 낚시 자리로 간다.
     * DemoTrio 틱(0.2초)이 섬 주민 목록과 함께 부른다 (DemoTrio 잠금 밖).
     */
    void demoGameCheck(List<ConversationResident> live){
        if(interview==null || !interview.active())return;
        List<Map.Entry<UUID,Session>> mine;
        synchronized(this){mine=sessions.entrySet().stream().filter(e->e.getValue().scripted).map(e->Map.entry(e.getKey(),e.getValue())).toList();}
        for(var e:mine){
            Session s=e.getValue();
            if(!silentDemo(s.agent))continue;
            var u=live.stream().filter(r->r.playerId().equals(e.getKey())).findFirst().orElse(null);
            if(u==null)continue;
            if(u.place().startsWith("mini:")){s.demoInGame=true;continue;}
            if("world".equals(u.place()) && s.demoInGame){
                s.demoInGame=false;demoEnded.add(e.getKey());
                close(e.getKey(),new Close(s.id,true,true));
                log.info("agent.conversation session={} demo game over: nahyun goes back to fishing",s.id);
            }
        }
    }
    /** 전체 질문에 여러 명이 답할 때 사이 간격 */
    static final long DEMO_ANSWER_GAP_MS=1600;
    /** 2026-11-20 3차: 사람마다 대답 빠르기가 다르게 (진행자 말 뒤 더하는 시간 · 앞사람 뒤 간격에 더함) */
    static final Map<String,Long> DEMO_ANSWER_PACE_MS=Map.of("나현",0L,"현민",400L,"종빈",900L);
    /** 매번 똑같은 박자가 아니게 더하는 0 ~ 이 값(ms) */
    static final long DEMO_ANSWER_JITTER_MS=500;
    /** 따라오는 시연 주민 한 명: 나현(에이전트, agent) 또는 종빈 · 현민(npc 코드) */
    record DemoFollower(String name,UUID agent,Session session,String npc) {}
    /**
     * 시연(2026-11-20): 진행자가 섬 채팅에 쓴 말. 진행자를 따라오는 시연 주민(나현 → 현민 → 종빈)이, 정해진 질문일 때만 섬 채팅으로 답한다.
     * 이름을 불러 물으면 그 사람만, 전체에게 물으면 차례로 1초 간격. 감정표현은 모두 sobad, "마음껏 진행해주세요"는 모두 말없이 인사하고 헤어진다.
     * 진행자의 말은 섬 채팅에 이미 한 번 보였다 (대화 API 로 다시 보내지 않음). 섬 잠금 안에서 불리므로 바로 다른 스레드로 넘긴다.
     */
    void heardIslandChat(UUID me,String text){
        if(interview==null || !interview.active() || text==null || text.isBlank())return;
        // 섬 잠금 안에서 불린다: 여기서는 어떤 잠금도 잡지 않고 바로 다른 스레드로 넘긴다.
        // (이 객체 · DemoTrio 잠금은 잡은 채로 섬을 부르는 곳이 있어, 여기서 잡으면 서로 기다리며 멈출 수 있다)
        long heardAt=System.currentTimeMillis();
        try{turnWorkers.execute(()->{
            Session s;synchronized(this){s=sessions.get(me);}
            // 들은 뒤에 시작한 동행은 이 말에 답하지 않는다 (따라오기 전에 한 말)
            boolean nahyun=s!=null && s.scripted && s.born<=heardAt && silentDemo(s.agent);
            if(nahyun || trio!=null)answerDemoQuestion(me,nahyun?s:null,text,heardAt);
        });}
        catch(java.util.concurrent.RejectedExecutionException busy){log.info("agent.conversation demo answer skipped user={} (busy)",me);}
    }
    void answerDemoQuestion(UUID me,Session s,String text){answerDemoQuestion(me,s,text,Long.MAX_VALUE);}
    void answerDemoQuestion(UUID me,Session s,String text,long heardAt){
        try{
            var live=island.conversationResidents();
            var u=live.stream().filter(r->r.playerId().equals(me)).findFirst().orElse(null);
            if(u==null)return;
            List<DemoFollower> followers=new ArrayList<>();
            synchronized(this){if(s!=null && sessions.get(me)==s)followers.add(new DemoFollower(null,s.agent,s,null));}
            if(trio!=null)for(var d:trio.followersOf(me,heardAt))followers.add(new DemoFollower(d.name(),null,null,d.code()));
            int order=0;
            for(var f:followers){
                ConversationResident a=null;String name=f.name();
                if(f.agent()!=null){
                    a=live.stream().filter(r->r.playerId().equals(f.agent())).findFirst().orElse(null);
                    if(a==null || !u.place().equals(a.place()))continue;
                    name=a.name();
                }
                if(AgentNames.otherCall(text,name) || AgentDemoInterview.addressesSomeoneElse(text,name))continue;
                var parsed=AgentDemoInterview.parse(text,name);
                if(!parsed.recognized() || parsed.has(AgentDemoInterview.Intent.DEPART))continue;
                if(parsed.has(AgentDemoInterview.Intent.PROCEED)){
                    // 말없이 인사하고 헤어져 각자 하러 감 (나현: 낚시 자리 · 현민: 농사 · 종빈: 쉬기) — 보내기 더블클릭과 같음
                    if(f.agent()!=null)close(me,new Close(f.session().id,true,true));
                    else trio.leave(f.npc(),System.currentTimeMillis());
                    continue;
                }
                var lines=AgentDemoInterview.LINES_BY_NAME.getOrDefault(f.agent()!=null?"나현":name,AgentDemoInterview.LINES);
                String line=parsed.reply(lines);
                if(f.agent()!=null && parsed.has(AgentDemoInterview.Intent.ACTIVITY))interview.chooseFishing(f.agent());
                if(line.isBlank() && parsed.emote()==null)continue;
                var agentResident=a;
                String emote=parsed.emote()==null?null:AgentDemoInterview.EMOTE_BY_NAME.getOrDefault(f.agent()!=null?"나현":name,parsed.emote());
                long pace=DEMO_ANSWER_PACE_MS.getOrDefault(f.agent()!=null?"나현":name,0L);
                long delay=DEMO_ANSWER_DELAY_MS+DEMO_ANSWER_GAP_MS*order++ +pace+java.util.concurrent.ThreadLocalRandom.current().nextLong(DEMO_ANSWER_JITTER_MS+1);
                replyClock.schedule(()->turnWorkers.execute(()->{
                    try{
                        if(agentResident!=null){
                            if(!line.isBlank())island.conversationSay(u,agentResident,UUID.randomUUID(),true,line,null);
                            if(emote!=null)island.agentEmote(agentResident.playerId(),emote);
                        }else{
                            if(!line.isBlank())trio.say(f.npc(),line);
                            if(emote!=null)trio.emote(f.npc(),emote);
                        }
                    }catch(RuntimeException apart){log.debug("agent.conversation demo answer skipped user={} reason={}",me,apart.getMessage());}
                }),delay,TimeUnit.MILLISECONDS);
            }
        }catch(RuntimeException apart){log.debug("agent.conversation demo answer skipped user={} reason={}",me,apart.getMessage());}
    }
    public record Open(UUID targetId) {}
    public record Address(String text) {}
    public record Turn(UUID sessionId, UUID requestId, String text) {}
    /** release 는 선택 칸: 화면의 keepalive · 예전 close 는 {sessionId} 만 보낸다 (없으면 false). primitive 면 없는 칸이 400 이 됨 */
    /** release: 동행 · 계획도 끝냄. stay(시연): 주민이 하던 일로 돌아가지 않고 그 자리에 멈춰 선다. */
    public record Close(UUID sessionId,Boolean release,Boolean stay) {
        public Close(UUID sessionId){this(sessionId,false,false);}
        public Close(UUID sessionId,Boolean release){this(sessionId,release,false);}
        public boolean released(){return Boolean.TRUE.equals(release);}
        public boolean stays(){return released() && Boolean.TRUE.equals(stay);}
    }
    private ApiProblem fail(int status,String code,String message) { return new ApiProblem(status,code,message); }
    /** The busy resident's id and name travel with the error, so a name call can say it in the chat in that resident's voice. */
    private ApiProblem busy(ConversationResident agent,String message) {
        Map<String,Object> details=new LinkedHashMap<>();details.put("playerId",agent.playerId().toString());
        if(agent.name()!=null)details.put("name",agent.name());
        return new ApiProblem(409,"AGENT_BUSY",message,details);
    }
    private List<ConversationResident> agents(List<ConversationResident> all) {
        Set<UUID> ids=accounts.agentIdsAmong(all.stream().map(ConversationResident::playerId).toList());
        return all.stream().filter(r -> ids.contains(r.playerId())).toList();
    }
    private ConversationResident user(UUID id,List<ConversationResident> all) {
        return all.stream().filter(r -> r.playerId().equals(id)).findFirst().orElseThrow(() -> fail(409,"NOT_ON_ISLAND","섬 연결을 다시 확인해 주세요."));
    }
    private boolean near(ConversationResident u,ConversationResident a) {
        return !u.playerId().equals(a.playerId()) && u.place().equals(a.place()) && (u.place().equals("world") || u.place().startsWith("space:"))
                ;
    }
    private ConversationResident[] validate(UUID me,UUID target) {
        if (target==null || !accounts.isAgent(target)) throw fail(404,"AGENT_NOT_FOUND","대화할 AI를 찾지 못했어요.");
        List<ConversationResident> all=island.conversationResidents();
        ConversationResident u=user(me,all),a=user(target,all);
        if (!near(u,a)) throw fail(409,"AGENT_NOT_NEAR","가까운 같은 공간에서 말해 주세요.");
        if (!island.conversationAllowed(me) || !island.conversationAllowed(target)) throw fail(403,"CHAT_NOT_ALLOWED","지금은 대화할 수 없어요.");
        if (u.place().startsWith("space:")) {
            UUID space=UUID.fromString(u.place().substring(6));
            if (!visits.present(me,space) || !visits.present(target,space)) throw fail(403,"SPACE_NOT_ALLOWED","공간 입장을 다시 확인해 주세요.");
        }
        if (turns.relation(target,me,false).tone().equals("none")) throw fail(403,"CHAT_NOT_ALLOWED","지금은 대화할 수 없어요.");
        return new ConversationResident[]{u,a};
    }
    public List<Map<String,Object>> nearby(UUID me) {
        var all=island.conversationResidents();var u=user(me,all);
        UUID space=u.place().startsWith("space:")?UUID.fromString(u.place().substring(6)):null;
        if(space!=null && !visits.present(me,space))throw fail(403,"SPACE_NOT_ALLOWED","공간 입장을 다시 확인해 주세요.");
        return agents(all).stream().filter(a -> near(u,a)).filter(a -> space==null || visits.present(a.playerId(),space))
                .map(a -> Map.<String,Object>of("playerId",a.playerId(),"publicId",a.publicId(),"name",a.name())).toList();
    }
    private synchronized void expire() {
        long now=System.currentTimeMillis();sessions.entrySet().removeIf(e -> now-e.getValue().touched>TTL);
        lastTurn.entrySet().removeIf(e -> now-e.getValue()>TTL);
    }
    @org.springframework.scheduling.annotation.Scheduled(fixedDelay=5000)
    public void cleanupDisconnected(){
        var live=island.conversationResidents();long now=System.currentTimeMillis();
        Map<UUID,UUID> closed=new LinkedHashMap<>();
        synchronized(this){sessions.entrySet().removeIf(e->{
            Session s=e.getValue();
            if(keptForStairs(e.getKey(),s,live,now))return false;
            // Both still connected is enough: walking into a home, a shop or a game room is not leaving the resident.
            boolean connected=live.stream().anyMatch(r->r.playerId().equals(e.getKey()) && r.connection().equals(s.userConnection))
                    && live.stream().anyMatch(r->r.playerId().equals(s.agent) && r.connection().equals(s.agentConnection));
            if(now-s.touched>TTL || !connected && now-s.touched>30_000){closed.put(e.getKey(),s.id);return true;}
            String idle=idleReason(s,live.stream().filter(r->r.playerId().equals(e.getKey())).findFirst().orElse(null),island.awaySince(e.getKey()),now);
            if(idle!=null){
                log.info("agent.conversation session={} target={} ended={} (no goodbye)",s.id,s.agent,idle);
                closed.put(e.getKey(),s.id);return true;
            }
            return false;
        });}
        if(interactions.enabled())closed.forEach((user,session)->interactions.cancelPending(user,session));
    }
    /**
     * The 63-building game (4-1): while the user picks residents in the game room (up to STAIRS_PICK_MS) and while the
     * invited partner is coming / playing / being called back, the conversation is not ended for being in different places.
     * Leaving the tab (AWAY) still ends it.
     */
    boolean keptForStairs(UUID user,Session s,List<ConversationResident> live,long now){
        var u=live.stream().filter(r->r.playerId().equals(user) && r.connection().equals(s.userConnection)).findFirst().orElse(null);
        if(u==null)return false;
        long away=island.awaySince(user);
        if(away>0 && now-away>=SAFETY_AWAY_END_MS)return false;
        if(holds.keeps(user,s.agent)){s.touched=now;s.activeAt=now;return true;}
        if(!STAIRS_PLACE.equals(u.place())){s.stairsSince=0;return false;}
        if(s.stairsSince==0)s.stairsSince=now;
        return now-s.stairsSince<STAIRS_PICK_MS && live.stream().anyMatch(r->r.playerId().equals(s.agent) && r.connection().equals(s.agentConnection));
    }
    /** The resident this user is talking with (their open conversation), or null. */
    public synchronized UUID partnerOf(UUID user){Session s=sessions.get(user);return s==null || System.currentTimeMillis()-s.touched>TTL?null:s.agent;}
    /** Another user who is talking with this resident, or null. */
    public synchronized UUID talkingWith(UUID agent,UUID except){
        long now=System.currentTimeMillis();
        return sessions.entrySet().stream().filter(e->!e.getKey().equals(except) && e.getValue().agent.equals(agent) && now-e.getValue().touched<=TTL).map(Map.Entry::getKey).findFirst().orElse(null);
    }
    /** Why a conversation without a goodbye should end now ("AWAY" / "IDLE"), or null. Moving counts as activity. */
    static String idleReason(Session s,ConversationResident user,long awaySince,long now){
        if(user!=null){
            boolean first=Double.isNaN(s.lastX);
            boolean moved=!first && (!user.place().equals(s.lastPlace) || Math.hypot(user.x()-s.lastX,user.z()-s.lastZ)>SAFETY_MOVE_M);
            if(first || moved){s.lastX=user.x();s.lastZ=user.z();s.lastPlace=user.place();}
            if(moved)s.activeAt=Math.max(s.activeAt,now);
        }
        if(awaySince>0 && now-awaySince>=SAFETY_AWAY_END_MS)return "AWAY";
        return null;
    }
    public Map<String,Object> open(UUID me,Open request) {
        if (request==null) throw fail(400,"INVALID_REQUEST","대상을 선택해 주세요.");
        var pair=validate(me,request.targetId());
        UUID invitedBy=holds.holder(request.targetId());
        if(invitedBy!=null && !invitedBy.equals(me))throw busy(pair[1],"지금 63빌딩 경기에 가는 중이에요.");
        Session previous;Map<String,Object> result;
        Map<UUID,UUID> takenOver=new LinkedHashMap<>();
        synchronized(this) {
            expire();
            // The latest caller wins: whoever was talking with (or walking with) this resident hands it over.
            var it=sessions.entrySet().iterator();
            while(it.hasNext()){
                var e=it.next();
                if(e.getKey().equals(me) || !e.getValue().agent.equals(request.targetId()))continue;
                takenOver.put(e.getKey(),e.getValue().id);handedOff.put(e.getKey(),pair[1].name());it.remove();
                log.info("agent.conversation session={} target={} handed over {}→{} (latest caller)",e.getValue().id,request.targetId(),e.getKey(),me);
            }
            Session existing=sessions.get(me);
            if(existing!=null && existing.place.equals(pair[0].place()) && existing.agent.equals(request.targetId()) && existing.userConnection.equals(pair[0].connection()) && existing.agentConnection.equals(pair[1].connection())){
                existing.touched=System.currentTimeMillis();
                previous=null;result=Map.of("sessionId",existing.id,"playerId",existing.agent,"publicId",pair[1].publicId(),"name",pair[1].name(),"visibility","nearby-public");
            }else{
            if (!sessions.containsKey(me) && sessions.size()>=1024) throw fail(429,"CHAT_BUSY","잠시 뒤 다시 말해 주세요.");
            Session s=new Session();s.agent=pair[1].playerId();s.userConnection=pair[0].connection();s.agentConnection=pair[1].connection();s.place=pair[0].place();
            s.lastX=pair[0].x();s.lastZ=pair[0].z();s.lastPlace=pair[0].place();previous=sessions.put(me,s);
            result=Map.of("sessionId",s.id,"playerId",s.agent,"publicId",pair[1].publicId(),"name",pair[1].name(),"visibility","nearby-public");
            }
        }
        handedOff.remove(me);
        if(interactions.enabled()){
            takenOver.forEach((other,session)->{interactions.cancelPending(other,session);interactions.cancelOpen(other,request.targetId());});
            interactions.cancelOthers(me,request.targetId());
        }
        if(previous!=null && interactions.enabled()){interactions.cancelPending(me,previous.id);if(previous.agent.equals(request.targetId()))interactions.cancelOpen(me,previous.agent);}
        // 시연 인터뷰: 오퍼레이터가 나현에게 말을 걸어도 출발 요청 전에는 부르지 않는다 (나현은 하던 자리에서 말로만 답함)
        boolean hold=interviewApplies(me,request.targetId());
        boolean demoCall=demo() && !hold;
        if(interactions.enabled()){
            var active=interactions.current(me,request.targetId());
            result=new LinkedHashMap<>(result);
            if(active!=null && (!demoCall || !active.isEmpty()) && !(demoCall && "conversation".equals(active.get("mode"))) && !(Boolean.TRUE.equals(active.get("stopped")) && Set.of("CANCELLED","FAILED","DONE","DECLINED").contains(active.get("status"))))result.put("interaction",active);
            else if(hold){
                UUID session=UUID.fromString(result.get("sessionId").toString());
                synchronized(this){Session current=sessions.get(me);if(current!=null && current.id.equals(session))current.holdOff=true;}
            }
            else {
                UUID session=UUID.fromString(result.get("sessionId").toString());
                try {
                    Runnable authorize=()->{
                    Session current; synchronized(this){current=sessions.get(me);}
                    if(current==null || !current.id.equals(session))throw fail(409,"SESSION_EXPIRED","대화 상대를 다시 선택해 주세요.");
                    current(me,current,validate(me,current.agent));
                    };
                    result.put("interaction",demo()?interactions.propose(me,request.targetId(),session,UUID.randomUUID(),pair[0],pair[1],null,authorize)
                            :interactions.pause(me,request.targetId(),session,pair[0],pair[1],authorize));
                }
                catch(ApiProblem unavailable){if(!AgentInteractions.HANDOFF.equals(unavailable.code()))result.put("pauseError",unavailable.getMessage());}
            }
        }
        if(demo()){
            result=new LinkedHashMap<>(result);
            result.put("addressNames",agents(island.conversationResidents()).stream().flatMap(a->AgentNames.aliases(a.name()).stream()).distinct().toList());
        }
        return result;
    }
    /**
     * 시연자가 나현을 더블클릭했을 때의 무대용 동행 시작.
     * 일반 대화 세션과 같은 수명·권한·연결 검사를 쓰되, 채팅·LLM 추론은 만들지 않는다.
     */
    public Map<String,Object> startScriptedFollow(UUID me) {
        return startScriptedFollow(me,null,true);
    }
    /**
     * 더블클릭 동행. presenter(시연 계정)는 대상이 없으면 나현이고, 나현과는 대화 대본(고정 대사)도 그대로 쓴다.
     * 그 밖에는 followEnabled 일 때만, 고른 주민이 말 없이 따라온다 (quiet: 채팅은 섬 전체 채팅으로).
     */
    public Map<String,Object> startScriptedFollow(UUID me,UUID requested,boolean presenter) {
        if(!presenter && !followEnabled) throw fail(409,"FOLLOW_DISABLED","지금은 주민과 함께 다닐 수 없어요.");
        if(!presenter && requested==null) throw fail(400,"INVALID_REQUEST","같이 다닐 주민을 골라 주세요.");
        if(!interactions.enabled()) throw fail(409,"INTERACTION_UNAVAILABLE","지금은 함께 움직이기 어려워요.");
        UUID target=requested!=null?requested:scriptedCompanion();
        // 2026-11-20: 시연 동행도 섬 채팅 그대로 (화면에 "○○에게 할 말" 대화 모드를 열지 않음). 정해진 질문은 heardIslandChat 이 답한다.
        boolean quiet=true;
        ConversationResident[] pair=validate(me,target);
        UUID invitedBy=holds.holder(target);
        if(invitedBy!=null && !invitedBy.equals(me))throw busy(pair[1],"지금 63빌딩 경기에 가는 중이에요.");
        Session previous;
        Session current;
        boolean fresh;
        synchronized(this) {
            expire();
            // 주민 1명은 유저 1명만 따라간다 (먼저 부른 사람이 임자). 시연 진행자(관리자 여럿)끼리도 같다.
            boolean taken=sessions.entrySet().stream().anyMatch(e->!e.getKey().equals(me) && e.getValue().agent.equals(target) && (quiet || e.getValue().scripted));
            if(taken)throw fail(409,"AGENT_TAKEN",pair[1].name()+" 님은 지금 다른 친구와 다니고 있어요.");
            if(quiet){
                // 섬 전체 동행 수 상한
                Session mine=sessions.get(me);
                long following=sessions.values().stream().filter(x->x.quiet && x!=mine).count();
                if(following>=followMaxActive)throw fail(429,"FOLLOW_BUSY","지금은 주민들이 바빠요. 잠시 뒤 다시 불러 주세요.");
            }
            Session existing=sessions.get(me);
            if(existing!=null && existing.agent.equals(target)) {
                current(me,existing,pair);
                current=existing;
                previous=null;
                fresh=false;
            } else {
                fresh=true;
                if(existing==null && sessions.size()>=1024) throw fail(429,"CHAT_BUSY","잠시 뒤 다시 시도해 주세요.");
                current=new Session(); current.agent=target; current.userConnection=pair[0].connection();
                current.agentConnection=pair[1].connection(); current.place=pair[0].place();
                current.lastX=pair[0].x(); current.lastZ=pair[0].z(); current.lastPlace=pair[0].place();
                previous=sessions.put(me,current);
            }
            current.scripted=true;
            current.quiet=quiet;
        }
        if(previous!=null) interactions.cancelPending(me,previous.id);
        UUID session=current.id;
        Map<String,Object> interaction=interactions.propose(me,target,session,
                UUID.nameUUIDFromBytes(("scripted-follow:"+me+":"+target).getBytes(java.nio.charset.StandardCharsets.UTF_8)),
                pair[0],pair[1],null,()->{
                    synchronized(this) {
                        Session live=sessions.get(me);
                        if(live==null || !live.id.equals(session)) throw fail(409,"SESSION_EXPIRED","동행을 다시 시작해 주세요.");
                        current(me,live,validate(me,target));
                    }
                });
        Map<String,Object> result=new LinkedHashMap<>();
        result.put("sessionId",session); result.put("playerId",target); result.put("publicId",pair[1].publicId());
        result.put("name",pair[1].name()); result.put("visibility","nearby-public"); result.put("silent",true);
        result.put("quiet",quiet);
        result.put("interaction",interaction);
        // 2026-11-19: 말없이 다가온다. 2026-11-20 시연: 나현은 손 흔들어 인사(👋 wave 감정표현)하고 따라온다 (모든 화면에 보임)
        if(!fresh || !(silentDemo(target) || Objects.equals(target,scriptedCompanionOrNull()))) return result;
        result.put("demoCompanion",true);
        result.put("greeted",island.agentEmote(target,DEMO_GREETING_EMOTE));
        return result;
    }
    /** 시연: 나현이 따라오기 시작할 때 · 동행을 끝내고 돌아갈 때 하는 감정표현 (감정표현 버튼의 "인사"). */
    static final String DEMO_GREETING_EMOTE="wave";
    private UUID scriptedCompanionOrNull(){
        try{return scriptedCompanion();}catch(ApiProblem none){return null;}
    }
    private UUID scriptedCompanion() {
        return db.sql("""
                SELECT p.id FROM players p
                  JOIN auth_identities ai ON ai.account_id=p.account_id AND ai.provider='LOCAL'
                  JOIN agent_cards c ON c.login_id=ai.provider_subject AND c.enabled
                 WHERE c.login_id=?
                """).param(ScriptedCompanionPolicy.NAHYUN_LOGIN_ID).query(UUID.class).optional()
                .orElseThrow(()->fail(404,"AGENT_NOT_FOUND","나현을 찾지 못했어요."));
    }
    private record ScriptedSession(Session session,ConversationResident[] pair) {}
    private ScriptedSession scriptedSession(UUID me) {
        UUID target;
        synchronized(this){Session s=sessions.get(me);target=s!=null && s.scripted?s.agent:null;}
        if(target==null) throw fail(409,"SESSION_EXPIRED","주민을 먼저 더블클릭해 동행을 시작해 주세요.");
        ConversationResident[] pair=validate(me,target);
        synchronized(this) {
            Session session=sessions.get(me);
            if(session==null || !session.agent.equals(target)) throw fail(409,"SESSION_EXPIRED","주민을 먼저 더블클릭해 동행을 시작해 주세요.");
            current(me,session,pair);
            return new ScriptedSession(session,pair);
        }
    }
    private Runnable scriptedAuthorization(UUID me,UUID session,UUID target) {
        return ()->{ synchronized(this) {
            Session live=sessions.get(me);
            if(live==null || !live.id.equals(session) || !live.agent.equals(target)) throw fail(409,"SESSION_EXPIRED","동행을 다시 시작해 주세요.");
            current(me,live,validate(me,target));
        }};
    }
    /**
     * The silent companion may cross into a game even though the player is no longer in the same island place.
     * It deliberately does not re-run {@link #validate}: the normal conversation cleanup owns the session lifetime.
     */
    private UUID followingAgentInSession(UUID me){
        synchronized(this){
            Session session=sessions.get(me);long now=System.currentTimeMillis();
            if(session==null || !session.scripted || now-session.touched>TTL)
                throw fail(409,"SESSION_EXPIRED","동행 중인 AI 주민을 먼저 더블클릭해 주세요.");
            session.touched=now;session.activeAt=now;
            return session.agent;
        }
    }
    private UUID scriptedAgentInSession(UUID me){
        UUID agent=followingAgentInSession(me);
        if(!agent.equals(scriptedCompanion()))throw fail(409,"SESSION_EXPIRED","나현을 먼저 더블클릭해 동행을 시작해 주세요.");
        return agent;
    }
    /** Put only the presentation companion into the present 63-building room as a server-controlled runner. */
    public Map<String,Object> startScriptedStairs(UUID me){
        StairsRelayService service=stairs==null?null:stairs.getIfAvailable();
        if(service==null)throw fail(409,"INTERACTION_UNAVAILABLE","지금은 63빌딩 방에 함께 들어가기 어려워요.");
        return service.joinScriptedCompanion(me,scriptedAgentInSession(me),"나현");
    }
    /** 현재 나를 따라오는 AI 주민을 이름과 무관하게 63빌딩 방의 자동 주자로 넣는다. */
    public Map<String,Object> startFollowingStairs(UUID me){
        StairsRelayService service=stairs==null?null:stairs.getIfAvailable();
        if(service==null || interactions==null || !interactions.enabled())throw fail(409,"INTERACTION_UNAVAILABLE","지금은 63빌딩 방에 함께 들어가기 어려워요.");
        UUID agent=followingAgentInSession(me);
        String name=island.conversationResidents().stream().filter(r->agent.equals(r.playerId())).map(Island.ConversationResident::name).findFirst().orElse("동행 주민");
        return service.joinScriptedCompanion(me,agent,name);
    }
    /** Put only the presentation companion into the present arcade racing room as a server-controlled driver. */
    public Map<String,Object> startScriptedRace(UUID me){
        RacingRoomService service=racingRooms==null?null:racingRooms.getIfAvailable();
        if(service==null)throw fail(409,"INTERACTION_UNAVAILABLE","지금은 레이싱 방에 함께 들어가기 어려워요.");
        return service.joinScriptedCompanion(me,scriptedAgentInSession(me),"나현");
    }
    /** The presenter is already driving. Switch the silent follow into the existing passenger protocol. */
    public Map<String,Object> startScriptedRide(UUID me) {
        if(!interactions.enabled()) throw fail(409,"INTERACTION_UNAVAILABLE","지금은 함께 움직이기 어려워요.");
        ScriptedSession scripted=scriptedSession(me); UUID session=scripted.session().id,agent=scripted.session().agent;
        Map<String,Object> interaction=interactions.proposeVehicle(me,agent,session,UUID.randomUUID(),scripted.pair()[0],scripted.pair()[1],null,"agent_passenger",scriptedAuthorization(me,session,agent));
        return Map.of("sessionId",session,"interaction",interaction,"silent",true);
    }
    /** Start the trusted home-entry flow before the presenter crosses the house door. */
    public Map<String,Object> startScriptedHome(UUID me,UUID space) {
        if(!interactions.enabled()) throw fail(409,"INTERACTION_UNAVAILABLE","지금은 함께 움직이기 어려워요.");
        ScriptedSession scripted=scriptedSession(me); UUID session=scripted.session().id,agent=scripted.session().agent;
        Map<String,Object> home=interactions.resolveHomeSpace(me,agent,space);
        Map<String,Object> interaction=interactions.proposeHome(me,agent,session,UUID.randomUUID(),scripted.pair()[0],scripted.pair()[1],home,scriptedAuthorization(me,session,agent));
        return Map.of("sessionId",session,"interaction",interaction,"silent",true);
    }
    public Map<String,Object> address(UUID me,Address request) {
        if (request==null || request.text()==null || request.text().length()>300) throw fail(400,"INVALID_REQUEST","말은 300자 이내로 입력해 주세요.");
        String text=request.text().strip();
        var all=island.conversationResidents();var u=user(me,all);
        // 2026-11-20 시연: 나현은 더블클릭으로 따라오는 중일 때만 질문에 답한다. 그냥 근처에 있을 때는 이름을 불러도 · 전체에게 물어도 답하지 않는다.
        UUID demoAgent=interview!=null && interview.active()?interview.agent():null;
        Session mine;synchronized(this){mine=sessions.get(me);}
        boolean followingDemo=demoAgent!=null && mine!=null && mine.scripted && demoAgent.equals(mine.agent);
        var candidates=agents(all).stream().filter(a -> near(u,a))
                .filter(a -> followingDemo || !a.playerId().equals(demoAgent))
                .filter(a -> !u.place().startsWith("space:") || (visits.present(me,UUID.fromString(u.place().substring(6))) && visits.present(a.playerId(),UUID.fromString(u.place().substring(6))))).toList();
        var called=candidates.stream().filter(a -> AgentConversationIntent.addressed(text,a.name())).toList();
        // 따라오는 나현을 이름으로 부른 말("나현님은 어제 뭐 드셨어요?")은 새 대화를 열지 않고 지금 동행 대화로 보낸다 (동행이 멈추지 않게)
        if(followingDemo && !called.isEmpty() && called.stream().allMatch(a->a.playerId().equals(demoAgent)))return Map.of("handled",false);
        boolean recruited=false;
        // 시연 인터뷰: 오퍼레이터가 전체(또는 나현)에게 한 정해진 질문 → 같은 곳에 있는 나현이 답한다. 다른 사람을 부른 말은 아님.
        // (나현이 따라오는 중이면 이 말은 동행 대화로 바로 가므로 여기서 새로 부르지 않는다)
        if(called.isEmpty() && !followingDemo && interviewOperator(me) && !AgentNames.otherCall(text,"")){
            UUID nahyun=interview.agent();
            var target=candidates.stream().filter(a->a.playerId().equals(nahyun)).findFirst();
            if(target.isPresent()){
                var parsed=AgentDemoInterview.parse(text,target.get().name());
                if(parsed.recognized() && (!parsed.has(AgentDemoInterview.Intent.DEPART) || interview.choseFishing(nahyun))){called=List.of(target.get());recruited=true;}
            }
        }
        if(called.isEmpty() && demo() && !AgentNames.otherCall(text,"") && Set.of("INVITE","RECRUIT").contains(AgentDemoDialogue.category(text))){
            var invited=candidates.stream().filter(a->talkingWith(a.playerId(),me)==null && !a.playerId().equals(demoAgent))
                    .min(Comparator.comparingDouble(a->Math.hypot(a.x()-u.x(),a.z()-u.z())));
            if(invited.isPresent()){called=List.of(invited.get());recruited=true;}
        }
        if (called.isEmpty()) {
            Session old;synchronized(this){old=sessions.get(me);}
            // 시연 인터뷰: 나현과 이야기하던 오퍼레이터가 다른 참가자를 부름 → 그 말만 보이고 나현과의 대화 · 동행은 그대로 (나현은 답하지 않음)
            String partnerName=old==null?"":all.stream().filter(a->a.playerId().equals(old.agent)).map(ConversationResident::name).findFirst().orElse("");
            if(old!=null && interviewApplies(me,old.agent) && (AgentNames.otherCall(text,partnerName) || AgentDemoInterview.addressesSomeoneElse(text,partnerName))){
                var oldAgent=all.stream().filter(a->a.playerId().equals(old.agent)).findFirst().orElse(null);
                boolean spoken=oldAgent!=null && island.conversationSay(u,oldAgent,UUID.randomUUID(),false,text,null);
                return spoken?Map.of("handled",true,"spoken",true,"sessionId",old.id):Map.of("handled",true,"publicSay",true,"sessionId",old.id);
            }
            if(old!=null && demo()){
                String oldName=all.stream().filter(a->a.playerId().equals(old.agent)).map(ConversationResident::name).findFirst().orElse("");
                if(AgentNames.otherCall(text,oldName) || agents(all).stream().anyMatch(a->AgentNames.addressed(text,a.name()) && !a.playerId().equals(old.agent))){
                    var oldAgent=all.stream().filter(a->a.playerId().equals(old.agent)).findFirst().orElse(null);
                    synchronized(this){if(sessions.get(me)!=old)return Map.of("handled",false);sessions.remove(me);}
                    if(oldAgent!=null)island.conversationSay(u,oldAgent,UUID.randomUUID(),false,text,null);
                    if(interactions.enabled()){interactions.cancelPending(me,old.id);interactions.cancelOpen(me,old.agent);}
                    return Map.of("handled",true,"ended",true);
                }
            }
            return Map.of("handled",false);
        }
        long mentioned=candidates.stream().filter(a -> AgentConversationIntent.mentions(text,a.name())).count();
        if (called.size()!=1 || !recruited && mentioned!=1) throw fail(409,"AMBIGUOUS_AGENT","대화할 AI 한 명을 선택해 주세요.");
        Map<String,Object> result=new LinkedHashMap<>(open(me,new Open(called.getFirst().playerId())));result.put("handled",true);return result;
    }
    /** 시연: 내가 물고기를 자랑하면 지금 같이 다니는 AI 주민이 잠깐 뒤 한마디 한다. */
    static final String FISH_SHOW_REPLY="오 ㅋㅋ 귀엽다";
    static final long FISH_SHOW_REPLY_DELAY_MS=1200;
    @org.springframework.context.event.EventListener
    public void onFishShown(com.ssafy.seoulisland.fishing.FishShown event){
        // 2026-11-20: 낚은 직후 자동 보여 주기에는 아무도 반응하지 않는다 (가방에서 직접 누른 자랑만)
        if(event.manual())reactToFishShow(event.playerId(),event.fishId());
    }
    void reactToFishShow(UUID me){reactToFishShow(me,null);}
    void reactToFishShow(UUID me,UUID fish){
        if(interviewOperator(me)){interviewBrag(me,fish);return;}
        if(!demo())return;
        Session s;synchronized(this){s=sessions.get(me);}
        if(s==null || silentDemo(s.agent))return;
        replyClock.schedule(()->turnWorkers.execute(()->{
            try{
                synchronized(this){if(sessions.get(me)!=s)return;}
                var pair=together(me,s);
                if(pair!=null)island.conversationSay(pair[0],pair[1],UUID.randomUUID(),true,FISH_SHOW_REPLY,null);
            }catch(RuntimeException apart){log.debug("agent.conversation fish-show reply skipped user={} reason={}",me,apart.getMessage());}
        }),FISH_SHOW_REPLY_DELAY_MS,TimeUnit.MILLISECONDS);
    }
    /** 시연 주민(나현): 물어본 정해진 질문 말고는 아무 말도 하지 않는다 (2026-11-20). */
    boolean silentDemo(UUID agent){
        return agent!=null && interview!=null && interview.active() && agent.equals(interview.agent());
    }
    /**
     * 시연 인터뷰: 나현이 따라오는 진행자가 가방에서 물고기를 자랑하면 나현도 한 번, 자기가 실제로 잡아 가진 물고기를
     * 기존 자랑 표시로 보여 준다. 말은 하지 않는다 (2026-11-20). 따라오지 않으면 · 가진 물고기가 없으면 아무것도 안 한다.
     * 같은 자랑의 재전달은 한 번으로 친다. 나현의 자랑은 FishShown 을 내지 않으므로 되돌아오지 않는다.
     */
    void interviewBrag(UUID me,UUID fish){
        UUID agent=interview.agent();
        boolean nahyun=agent!=null && !agent.equals(me);
        if(nahyun)synchronized(this){Session s=sessions.get(me);nahyun=s!=null && s.scripted && agent.equals(s.agent);}
        // 2026-11-20 3차: 따라오는 종빈 · 현민도 자기 물고기를 말없이 자랑한다 (계정이 없어 정해 둔 물고기)
        var npcs=trio==null?List.<com.ssafy.seoulisland.demo.DemoTrio.Def>of():trio.followersOf(me);
        if(!nahyun && npcs.isEmpty())return;
        if(!interview.firstBrag(me,fish))return;
        if(nahyun)replyClock.schedule(()->turnWorkers.execute(()->{
            try{
                var live=island.conversationResidents();
                var u=live.stream().filter(r->r.playerId().equals(me)).findFirst().orElse(null);
                var a=live.stream().filter(r->r.playerId().equals(agent)).findFirst().orElse(null);
                if(u==null || a==null || !u.place().equals(a.place()) || Math.hypot(u.x()-a.x(),u.z()-a.z())>FISH_SHOW_RANGE){log.info("agent.conversation demo brag skipped user={} (nahyun not beside)",me);return;}
                if(!interview.brag(agent))log.info("agent.conversation demo brag skipped user={} (no fish or show refused)",me);
            }catch(RuntimeException apart){log.debug("agent.conversation demo brag skipped user={} reason={}",me,apart.getMessage());}
        }),FISH_SHOW_REPLY_DELAY_MS,TimeUnit.MILLISECONDS);
        int k=1;
        for(var d:npcs){
            long delay=FISH_SHOW_REPLY_DELAY_MS+DEMO_BRAG_GAP_MS*k++;
            replyClock.schedule(()->turnWorkers.execute(()->{
                try{trio.showFish(d.code());}
                catch(RuntimeException apart){log.debug("agent.conversation demo npc brag skipped user={} reason={}",me,apart.getMessage());}
            }),delay,TimeUnit.MILLISECONDS);
        }
    }
    /** 여러 명이 자랑할 때 사이 간격 */
    static final long DEMO_BRAG_GAP_MS=900;
    /** 물고기 자랑이 보이는 거리 (Island.showFish 와 같음) */
    static final double FISH_SHOW_RANGE=70;
    public void close(UUID me,Close request) {
        UUID removed=null,agent=null;boolean quiet=false;
        synchronized(this){
            Session s=sessions.get(me);
            if(s!=null && request!=null && s.id.equals(request.sessionId())){sessions.remove(me);removed=s.id;agent=s.agent;quiet=s.quiet;}
        }
        if(removed!=null && interactions.enabled()){
            // 나현(고정 낚시 주민)은 동행을 끝내면 바로 원래 낚시 자리로 (끝인사와 같은 FAREWELL → 실행기 releasedHold 0)
            if((request.stays() || request.released()) && (silentDemo(agent) || agent.equals(scriptedCompanionOrNull()))){
                // 2026-11-20 시연: 알림 없이 손 흔들어 인사하고, 실행기가 걸어서 낚시 자리로 돌아간다
                island.agentEmote(agent,DEMO_GREETING_EMOTE);
                interactions.cancelOpen(me,agent,AgentInteractions.FAREWELL);
            }
            // 시연 "그 자리에 멈춤": 멈춤 이유(RELEASED)를 먼저 남긴다 (cancelPending 의 SESSION_CHANGED 가 먼저 닫지 않게)
            else if(request.stays() && (interactions.demo() || quiet))interactions.cancelOpen(me,agent,AgentInteractions.RELEASED);
            interactions.cancelPending(me,removed);
            if(request.released())interactions.cancelOpen(me,agent);
        }
    }
    public Map<String,Object> keepalive(UUID me,Close request){
        Session s; synchronized(this){s=sessions.get(me);}
        if(s==null || request==null || !s.id.equals(request.sessionId()))throw expired(me);
        // 63빌딩 경기 (4-1): the partner invited by this user is on its way / playing. The conversation waits quietly.
        if(me.equals(holds.holder(s.agent))){synchronized(this){s.touched=System.currentTimeMillis();}return Map.of("sessionId",s.id);}
        if(holds.rejoinDue(me,s.agent))return rejoinAfterStairs(me,s);
        var together=together(me,s);
        synchronized(this){s.touched=System.currentTimeMillis();}
        Map<String,Object> result=new LinkedHashMap<>();result.put("sessionId",s.id);
        if(together==null){
            // One of them already went into (or out of) the home: the conversation waits for the other a moment.
            // 시연: 사용자가 게임 · 가게 안에 있는 동안에도 기다리는 동행이 살아 있다고 알린다 (나오면 그대로 다시 따라감).
            if(interactions.demo() || s.quiet)interactions.touchConversation(me,s.agent,s.id,()->{synchronized(this){if(sessions.get(me)!=s)throw fail(409,"SESSION_EXPIRED","대화 상대를 다시 선택해 주세요.");}});
            // 시연: 사용자가 먼저 집(친구 집 포함)에 들어갔으면 따라오던 주민도 그 집으로 따라 들어온다.
            if(interactions.demo() || s.quiet)joinHome(me,s);
            if(interactions.enabled()){var action=interactions.current(me,s.agent);if(action!=null)result.put("interaction",action);}
            return result;
        }
        if(interactions.enabled())interactions.touchConversation(me,s.agent,s.id,()->current(me,s,validate(me,s.agent)));
        boolean holdOff;synchronized(this){holdOff=s.holdOff;}
        if(holdOff){
            // 시연 인터뷰: 출발 요청 전 — 부르지도, 차에 태우지도 않는다
            if(interactions.enabled()){var action=interactions.current(me,s.agent);if(action!=null)result.put("interaction",action);}
            return result;
        }
        if(interactions.demo() || s.quiet)rideWhenDriving(me,s,together);
        if(interactions.enabled()){
            var action=interactions.current(me,s.agent);
            // A call that ran out (path, space change, slow start) is simply made again: the resident keeps coming back
            // to this user until the goodbye. While the previous plan is still stopping, it waits without a notice.
            if(action!=null && !recallable(action)){
                result.put("interaction",action);
            }
            else if(action!=null && "FAILED".equals(action.get("status")) && !recallDue(s)){
                result.put("interaction",action);
            }
            else try {
                // A ride just ended (got out of the car): the resident follows again; its call may briefly be unavailable while it alights.
                if(action!=null && AgentInteractionVehicles.ride(String.valueOf(action.get("mode"))))synchronized(this){
                    if(!Objects.equals(s.rideEnded,action.get("id"))){s.rideEnded=action.get("id");s.homeLeftAt=System.currentTimeMillis();}
                }
                var pair=validate(me,s.agent);
                result.put("interaction",interactions.pause(me,s.agent,s.id,pair[0],pair[1],()->current(me,s,validate(me,s.agent))));
            } catch(ApiProblem unavailable){
                // Right after walking out of a home the resident is still leaving it: call again on the next keepalive without a notice.
                boolean leavingHome;synchronized(this){leavingHome=s.homeLeftAt>0 && System.currentTimeMillis()-s.homeLeftAt<HOME_REJOIN_QUIET_MS;}
                if(!leavingHome && !AgentInteractions.HANDOFF.equals(unavailable.code()))result.put("pauseError",unavailable.getMessage());
            }
        }
        return result;
    }
    private void joinHome(UUID me,Session s){
        var live=island.conversationResidents();
        var u=live.stream().filter(r->r.playerId().equals(me) && r.connection().equals(s.userConnection)).findFirst().orElse(null);
        var a=live.stream().filter(r->r.playerId().equals(s.agent) && r.connection().equals(s.agentConnection)).findFirst().orElse(null);
        if(u==null || a==null || !u.place().startsWith("space:") || !"world".equals(a.place()))return;
        try{
            var joined=interactions.joinHomeInside(me,s.agent,s.id,u,a,()->{synchronized(this){if(sessions.get(me)!=s)throw fail(409,"SESSION_EXPIRED","대화 상대를 다시 선택해 주세요.");}});
            if(joined!=null)log.info("agent.conversation session={} target={} join-home {}",s.id,s.agent,u.place());
        }catch(ApiProblem notYet){/* still getting out of the car / stopping the previous plan: the next keepalive tries again */}
    }
    /** Ended for good (stopped): call again. FAILED/CANCELLED but still stopping, or still open: keep showing it. */
    static boolean recallable(Map<String,Object> action){
        return Boolean.TRUE.equals(action.get("stopped")) && Set.of("CANCELLED","DONE","DECLINED","FAILED").contains(action.get("status"));
    }
    /** Automatic re-calls after a failure are spaced out (never a tight loop). */
    static final long RECALL_GAP_MS=4_000;
    private synchronized boolean recallDue(Session s){
        long now=System.currentTimeMillis();
        if(now-s.recallAt<RECALL_GAP_MS)return false;
        s.recallAt=now;return true;
    }
    /** SESSION_EXPIRED, telling a user whose resident went to a newer caller what happened (once). */
    private ApiProblem expired(UUID me){
        if(demoEnded.remove(me))return fail(409,"DEMO_ENDED","");
        String name=handedOff.remove(me);
        return name==null?fail(409,"SESSION_EXPIRED","대화 상대를 다시 선택해 주세요.")
                :fail(409,"SESSION_EXPIRED",name+" 님은 다른 분이 불러서 그쪽으로 갔어요.");
    }
    /**
     * After the 63-building game the resident that was talking with (following) this user is called back once:
     * a new call even when the follow ended while the user was in the game room. Until both are back on the island
     * (results screen, leaving the room) the conversation just waits.
     */
    private Map<String,Object> rejoinAfterStairs(UUID me,Session s){
        Map<String,Object> result=new LinkedHashMap<>();result.put("sessionId",s.id);
        ConversationResident[] pair;
        try{pair=validate(me,s.agent);}catch(ApiProblem apart){synchronized(this){s.touched=System.currentTimeMillis();}return result;}
        synchronized(this){
            // The session was opened on the island; it continues there.
            if(sessions.get(me)!=s)throw fail(409,"SESSION_EXPIRED","대화 상대를 다시 선택해 주세요.");
            s.touched=System.currentTimeMillis();s.activeAt=s.touched;
            if(!s.place.equals(pair[0].place()) || !s.userConnection.equals(pair[0].connection()) || !s.agentConnection.equals(pair[1].connection()))return result;
        }
        if(!interactions.enabled()){holds.rejoined(s.agent);return result;}
        try{
            var call=interactions.pause(me,s.agent,s.id,pair[0],pair[1],()->current(me,s,validate(me,s.agent)));
            if(call!=null && AgentInteractions.OPEN.contains(String.valueOf(call.get("status")))){holds.rejoined(s.agent);result.put("interaction",call);}
        }catch(ApiProblem notYet){/* still leaving the game room: the next keepalive calls again */}
        return result;
    }
    /** "차 타자" without saying who drives: while the user already drives their own car, the resident gets in it. */
    String rideRole(UUID me,String role){
        boolean driving=drivingOwnCar(me);
        // 시연: "같이 타자" · "내 차 타" · "차에 타" = 주민이 내 차에 탐. 아직 차를 안 몰면 다음 운전까지 기다렸다가 탐 (RIDE_LATER)
        if(interactions.demo() && Set.of("unspecified","agent_passenger").contains(role))return driving?"agent_passenger":RIDE_LATER;
        if(!"unspecified".equals(role))return role;
        return driving?"agent_passenger":role;
    }
    private boolean drivingOwnCar(UUID me){
        var mine=island.conversationVehicle(me);
        return mine!=null && mine.on() && mine.driving() && mine.driver()==null && me.equals(mine.owner());
    }
    /** 시연: 동승 요청을 다음 운전까지 기억하는 시간 · 그 표시 */
    static final long RIDE_WANT_MS=180_000;
    static final String RIDE_LATER="agent_passenger_later";
    /**
     * 시연: 걷는 중에 들은 "같이 타자" — 유저가 RIDE_WANT_MS 안에 자기 차를 몰기 시작하면 그 차에 타러 간다 (한 번만 쓰고 지움).
     * 이미 차 동행이 열려 있으면 지우기만 한다. 차 · 면허 · 자리 문제면 지우고 다시 시도하지 않는다.
     */
    void rideWhenDriving(UUID me,Session s,ConversationResident[] pair){
        if(autoRideWhenDriving(me,s,pair))return;
        long wanted;synchronized(this){wanted=s.rideWanted;}
        if(wanted==0)return;
        if(System.currentTimeMillis()-wanted>RIDE_WANT_MS){synchronized(this){s.rideWanted=0;}return;}
        if(!drivingOwnCar(me))return;
        synchronized(this){if(s.rideWanted!=wanted)return;s.rideWanted=0;}
        var action=interactions.current(me,s.agent);
        if(action!=null && AgentInteractions.OPEN.contains(String.valueOf(action.get("status"))) && AgentInteractionVehicles.ride(String.valueOf(action.get("mode"))))return;
        try{
            interactions.proposeVehicle(me,s.agent,s.id,UUID.randomUUID(),pair[0],pair[1],null,"agent_passenger",()->current(me,s,validate(me,s.agent)));
            log.info("agent.conversation session={} target={} demo ride: boarding the user's car",s.id,s.agent);
        }catch(ApiProblem notNow){log.info("agent.conversation session={} target={} demo ride skipped={}",s.id,s.agent,notNow.code());}
    }
    /** 시연: 유저가 자기 차를 몬 지 이만큼 지나면 같이 다니는 주민이 말없이 그 차에 탄다 (따로 차를 타고 따라오지 않음). */
    static final long AUTO_RIDE_AFTER_MS=3_000;
    /**
     * 시연: 유저가 자기 차를 AUTO_RIDE_AFTER_MS 넘게 몰고 있으면 동행 주민이 그 차에 타러 간다 (운전 한 번에 한 번).
     * 내리면(운전이 끝나면) 기존 동승 처리로 같이 내리고, 다음 운전에서 다시 탄다. 이미 차 동행이 열려 있으면 아무것도 안 함.
     * @return 이번 확인에서 탈 차례를 처리했으면 true (말로 부탁한 "같이 타자" 기억은 그다음에 본다)
     */
    boolean autoRideWhenDriving(UUID me,Session s,ConversationResident[] pair){
        long now=System.currentTimeMillis();
        if(!drivingOwnCar(me)){synchronized(this){s.drivingSince=0;s.autoRideAsked=false;}return false;}
        synchronized(this){
            if(s.rideRefused)return false;
            if(s.drivingSince==0)s.drivingSince=now;
            if(s.autoRideAsked || now-s.drivingSince<AUTO_RIDE_AFTER_MS)return s.autoRideAsked;
            s.autoRideAsked=true;s.rideWanted=0;
        }
        var action=interactions.current(me,s.agent);
        if(action!=null && AgentInteractions.OPEN.contains(String.valueOf(action.get("status"))) && AgentInteractionVehicles.ride(String.valueOf(action.get("mode"))))return true;
        try{
            interactions.proposeVehicle(me,s.agent,s.id,UUID.randomUUID(),pair[0],pair[1],null,"agent_passenger",()->current(me,s,validate(me,s.agent)));
            log.info("agent.conversation session={} target={} demo auto ride: boarding the user's car after {}ms",s.id,s.agent,now-s.drivingSince);
        }catch(ApiProblem notNow){log.info("agent.conversation session={} target={} demo auto ride skipped={}",s.id,s.agent,notNow.code());}
        return true;
    }
    /** A home visit may leave the user and the resident in different places this long (one walks in or out first). */
    static final long HOME_TRANSIT_MS=60_000;
    /** After coming out of a home together, a failed re-call is retried quietly this long. */
    static final long HOME_REJOIN_QUIET_MS=30_000;
    /**
     * validate + current for a turn or keepalive. A home visited together in this conversation carries the conversation
     * between the world and that home: once both stand in the same one of those places the session moves there,
     * and while one of them is still on the way in or out (null, at most HOME_TRANSIT_MS) the conversation waits instead of ending.
     */
    private ConversationResident[] together(UUID me,Session s){
        ConversationResident[] pair;
        try{pair=validate(me,s.agent);}
        catch(ApiProblem apart){
            if(!"AGENT_NOT_NEAR".equals(apart.code()))throw apart;
            // Into a home, a shop, a game room or across the water first: the conversation (and the call) waits for
            // the two to meet again instead of ending. Only a real disconnect or a goodbye ends it.
            if(inTransit(me,s) || bothConnected(me,s))return null;
            throw apart;
        }
        String place;synchronized(this){place=s.place;}
        if(!place.equals(pair[0].place()) && interactions.enabled()){
            var shared=interactions.sharedPlaces(me,s.agent,s.id);
            if(shared.contains(place) && shared.contains(pair[0].place()))synchronized(this){
                if(sessions.get(me)==s && s.place.equals(place)){
                    s.place=pair[0].place();
                    if(place.startsWith("space:") && "world".equals(s.place))s.homeLeftAt=System.currentTimeMillis();
                    log.info("agent.conversation session={} target={} moved={}→{} (home visit)",s.id,s.agent,place,s.place);
                }
            }
        }
        current(me,s,pair);
        synchronized(this){s.apartSince=0;}
        return pair;
    }
    private boolean bothConnected(UUID me,Session s){
        var live=island.conversationResidents();
        return live.stream().anyMatch(r->r.playerId().equals(me) && r.connection().equals(s.userConnection))
                && live.stream().anyMatch(r->r.playerId().equals(s.agent) && r.connection().equals(s.agentConnection));
    }
    private boolean inTransit(UUID me,Session s){
        if(!interactions.enabled())return false;
        var live=island.conversationResidents();
        var u=live.stream().filter(r->r.playerId().equals(me) && r.connection().equals(s.userConnection)).findFirst().orElse(null);
        var a=live.stream().filter(r->r.playerId().equals(s.agent) && r.connection().equals(s.agentConnection)).findFirst().orElse(null);
        if(u==null || a==null)return false;
        var shared=interactions.sharedPlaces(me,s.agent,s.id);
        if(!shared.contains(u.place()) || !shared.contains(a.place()))return false;
        long now=System.currentTimeMillis();
        synchronized(this){
            if(sessions.get(me)!=s || !shared.contains(s.place))return false;
            if(s.apartSince==0)s.apartSince=now;
            return now-s.apartSince<=HOME_TRANSIT_MS;
        }
    }
    synchronized boolean pendingCurrent(UUID user,UUID session,UUID agent){
        Session s=sessions.get(user);return s!=null && s.id.equals(session) && s.agent.equals(agent) && System.currentTimeMillis()-s.touched<TTL;
    }
    private void current(UUID me,Session s,ConversationResident[] pair) {
        synchronized(this) {
            if(sessions.get(me)!=s || System.currentTimeMillis()-s.touched>TTL
                    || !s.userConnection.equals(pair[0].connection()) || !s.agentConnection.equals(pair[1].connection()) || !s.place.equals(pair[0].place()))
                throw fail(409,"SESSION_EXPIRED","대화 상대를 다시 선택해 주세요.");
        }
    }
    public Map<String,Object> turn(UUID me,Turn request) {
        Session s;
        synchronized(this){s=sessions.get(me);}
        if(s==null || request==null || !s.id.equals(request.sessionId()))throw expired(me);
        if(request.requestId()==null || request.text()==null || request.text().isBlank() || request.text().length()>300)
            throw fail(400,"INVALID_REQUEST","말은 1~300자로 입력해 주세요.");
        String text=Island.cleanConversationText(request.text());
        var pair=together(me,s);
        if(pair==null)throw fail(409,"AGENT_MOVING","금방 갈게요. 만나면 이어서 얘기해요.");
        String body=AgentConversationIntent.withoutVocative(text,pair[1].name());
        UUID requestId=request.requestId();
        CompletableFuture<Map<String,Object>> work;
        synchronized(this) {
            expire();
            current(me,s,pair);
            var cached=s.replies.get(requestId);
            if(cached!=null) {
                if(!cached.get("text").equals(text)) throw fail(409,"REQUEST_MISMATCH","이미 보낸 요청이에요.");
                return cached;
            }
            if(s.processed.contains(requestId))throw fail(409,"REQUEST_EXPIRED","지난 요청은 다시 실행할 수 없어요. 새로 입력해 주세요.");
            if(s.inflight.contains(requestId))throw fail(409,"REQUEST_PENDING","앞서 보낸 말에 답하는 중이에요.");
            if(s.inflight.size()>=MAX_PENDING_TURNS)throw fail(429,"CHAT_BUSY","보낸 말을 차례대로 확인하고 있어요.");
            s.touched=System.currentTimeMillis();s.activeAt=s.touched;lastTurn.put(me,s.touched);
            Long spokenAt=s.spoken.get(requestId);
            if(spokenAt==null) {
                // The user's own words are public at once; a retry of the same request never repeats them.
                if(!island.conversationSay(pair[0],pair[1],requestId,false,text,null)){
                    s.processed.add(requestId);
                    throw fail(409,"SESSION_EXPIRED","대화 상대를 다시 선택해 주세요.");
                }
                spokenAt=System.currentTimeMillis();s.spoken.put(requestId,spokenAt);
                while(s.spoken.size()>40)s.spoken.remove(s.spoken.keySet().iterator().next());
            }
            var scriptedBye=demo()?AgentDemoScript.match(pair[1].name(),body):null;
            boolean scriptedFarewell=scriptedBye!=null && "farewell".equals(scriptedBye.action());
            if(scriptedFarewell || AgentConversationIntent.farewell(body,s.recent)) {
                // A goodbye needs no answer: the resident simply leaves, and any reply still waiting is dropped.
                // 시연 대본의 작별 줄만은 대본 답을 한 번 말하고 헤어진다.
                if(scriptedFarewell)island.conversationSay(pair[0],pair[1],requestId,true,Island.cleanConversationText(scriptedBye.reply()),requestId);
                s.processed.add(requestId);sessions.remove(me);
                // 시연 인터뷰 초기화: 끝인사로 헤어지면 낚시 선택을 지운다
                if(interviewApplies(me,s.agent))interview.reset(s.agent);
                log.info("agent.conversation request={} target={} intent=FAREWELL ended",requestId,s.agent);
                work=null;
            } else {
                s.inflight.add(requestId);
                final long at=spokenAt;
                work=s.chain.handle((x,e)->null).thenApplyAsync(v->turnOrdered(me,request,text,s,at),turnWorkers);
                s.chain=work;
            }
        }
        if(work==null) {
            // Goodbye (or "그만 따라와"): the call, the follow and anything else with this resident end; it returns to its own work.
            // 시연: 끝인사 이유(FAREWELL)를 먼저 남긴다 (cancelPending 의 SESSION_CHANGED 와 구별해 실행기가 바로 하던 일로 돌아가게)
            if(interactions.enabled()){if(interactions.demo())interactions.cancelOpen(me,s.agent,AgentInteractions.FAREWELL);interactions.cancelPending(me,s.id);interactions.cancelOpen(me,s.agent);}
            Map<String,Object> ended=new LinkedHashMap<>(Map.of("contract","agent-conversation-v1","sessionId",s.id,"requestId",requestId,"targetId",s.agent,
                    "text",text,"reply","","intent","FAREWELL","state","UNDERSTOOD","by","farewell"));
            ended.put("ended",true);return ended;
        }
        try { return work.get(TURN_WAIT_SECONDS,TimeUnit.SECONDS); }
        catch(ExecutionException failed) {
            if(failed.getCause() instanceof RuntimeException runtime)throw runtime;
            throw fail(503,"MODEL_BUSY","다시 말해 주세요.");
        }
        catch(TimeoutException late){
            // Still queued behind earlier words: it keeps its place and the reply arrives by broadcast. Never "다시 보내 주세요".
            log.info("agent.conversation request={} target={} still queued after {}s",requestId,s.agent,TURN_WAIT_SECONDS);
            return accepted(s,requestId,text);
        }
        catch(InterruptedException interrupted){Thread.currentThread().interrupt();return accepted(s,requestId,text);}
    }
    /** The words were heard and wait their turn; the answer comes by broadcast like every other reply. */
    private Map<String,Object> accepted(Session s,UUID requestId,String text){
        Map<String,Object> out=new LinkedHashMap<>();
        out.put("contract","agent-conversation-v1");out.put("sessionId",s.id);out.put("requestId",requestId);out.put("targetId",s.agent);
        out.put("text",text);out.put("reply","");out.put("intent","CHAT");out.put("state","QUEUED");out.put("by","queued");out.put("queued",true);
        out.put("replyDelayMs",TURN_BUDGET_MS*MAX_PENDING_TURNS);return out;
    }
    private Map<String,Object> turnOrdered(UUID me,Turn request,String text,Session s,long spokenAt) {
        long started=System.currentTimeMillis();String by="prepared";
        try {
            var pair=validate(me,s.agent);current(me,s,pair);
            String body=AgentConversationIntent.withoutVocative(text,pair[1].name());
            var meaning=AgentConversationIntent.of(body);boolean polite=demo()?AgentDemoDialogue.polite(s.agent):POLITE;
            String demoCategory=demo()?AgentDemoDialogue.category(body):"UNKNOWN";
            if(demo() && demoCategory.equals("UNKNOWN") && (meaning.intent().equals("ACTIVITY") || body.matches(".*(?:하자고|가자고|할래라고|하자는|하자던).*")))
                meaning=new AgentConversationIntent.Meaning("CHAT","none","none","UNDERSTOOD");
            if(demo() && Set.of("INVITE","RECRUIT").contains(demoCategory))meaning=new AgentConversationIntent.Meaning("ACTIVITY","companion",body.contains("낚시")?"fishing":"game","REQUESTED");
            // 시연 인터뷰 (오퍼레이터 → 나현만): 정해진 질문은 LLM · 대본 없이 확정 대사와 실제 행동으로. 다른 사람을 부른 말은 아님.
            boolean interviewTarget=interviewApplies(me,s.agent);
            // 오퍼레이터가 나현과 이야기하던 중 다른 참가자를 지목한 말 ("주현님은 뭐 하고 싶으세요?"): 나현은 끼어들지 않는다
            boolean interviewAside=interviewTarget && (AgentNames.otherCall(body,pair[1].name()) || AgentDemoInterview.addressesSomeoneElse(body,pair[1].name()));
            var interviewed=interviewTarget && !interviewAside?AgentDemoInterview.parse(body,pair[1].name()):AgentDemoInterview.Parsed.NONE;
            // 출발 요청 → 실제 따라가기 ("전 낚시할래요!" 뒤면 낚시하러 함께 가는 것으로 답한다)
            boolean interviewDepart=interviewed.has(AgentDemoInterview.Intent.DEPART);
            boolean interviewLine=interviewed.recognized() && !interviewDepart || interviewAside;
            if(interviewDepart)meaning=new AgentConversationIntent.Meaning("ACTIVITY","companion",interview.choseFishing(s.agent)?"fishing":"follow","REQUESTED");
            else if(interviewLine)meaning=new AgentConversationIntent.Meaning("CHAT","none","none","UNDERSTOOD");
            boolean interviewing=interviewDepart || interviewLine;
            // 2026-11-20 시연: 나현은 정해진 질문 말고는 아무 말도 하지 않는다 (대본 · 준비 대사 · 이름 대답 · 행동 요청 모두 없음)
            boolean muted=!interviewing && silentDemo(s.agent);
            // "같이 타지 마" · "그만" 같은 말은 기다리던 동승 요청을 지운다 (반대로 처리하지 않음)
            if("CANCEL".equals(meaning.intent()))synchronized(this){s.rideWanted=0;s.rideRefused=true;}
            // 시연 대본: 대본이 있는 주민(예: 나현)은 정해진 말에 정해진 행동 · 답만 한다.
            var scripted=demo() && !interviewing && !muted?AgentDemoScript.match(pair[1].name(),body):null;
            if(scripted!=null)meaning=switch(scripted.action()){
                case "follow"->new AgentConversationIntent.Meaning("ACTIVITY","companion",scripted.activity(),"REQUESTED");
                case "ride"->new AgentConversationIntent.Meaning("VEHICLE","agent_passenger","ride","REQUESTED");
                default->new AgentConversationIntent.Meaning("CHAT","none","none","UNDERSTOOD");
            };
            String nameAsk;
            synchronized(this){nameAsk=scripted!=null || interviewing?null:AgentConversationIntent.nameQuestion(body,System.currentTimeMillis()-s.selfNameAt<SELF_NAME_FOLLOWUP_MS);}
            boolean grounded=scripted==null && !interviewing && nameAsk==null && knowledge.supports(body) && !(demo() && demoCategory.equals("DOING"));
            boolean commandsEnabled=interactions.enabled();
            boolean confirmFollow,destinationQuestion;
            boolean vehicleRoleQuestion,homeQuestion;String pendingVehicleRole;UUID homeOwner;
            synchronized(this){current(me,s,pair);boolean fresh=System.currentTimeMillis()-s.questionAt<30_000;confirmFollow=fresh && s.confirmFollow;destinationQuestion=fresh && s.destinationQuestion;vehicleRoleQuestion=fresh && s.vehicleRoleQuestion;pendingVehicleRole=fresh?s.vehicleRole:null;homeQuestion=fresh && s.homeQuestion;homeOwner=fresh?s.homeOwner:null;s.confirmFollow=false;s.destinationQuestion=false;s.vehicleRoleQuestion=false;s.vehicleRole=null;s.homeQuestion=false;s.homeOwner=null;}
            boolean confirmed=scripted==null && commandsEnabled && confirmFollow && body.matches("(?:응|그래|좋아|맞아|네|예)[.!?~]*");
            // A new unambiguous server-known destination replaces a pending house clarification.
            if(scripted==null && !interviewing && commandsEnabled && homeQuestion && interactions.destination(AgentConversationIntent.vehicleDestination(body))!=null){homeQuestion=false;homeOwner=null;destinationQuestion=true;}
            if(confirmed)meaning=new AgentConversationIntent.Meaning("FOLLOW","companion","follow","REQUESTED");
            if(scripted==null && !interviewing && commandsEnabled && destinationQuestion && !grounded && meaning.intent().equals("CHAT"))meaning=new AgentConversationIntent.Meaning("DESTINATION","companion","travel","NEEDS_CONFIRMATION");
            if(scripted==null && !interviewing && commandsEnabled && !grounded && (AgentInteractionHomes.request(body) || homeQuestion && Set.of("CHAT","DESTINATION").contains(meaning.intent())))meaning=new AgentConversationIntent.Meaning("DESTINATION","companion","home","REQUESTED");
            String answeredRole=scripted==null && !interviewing && commandsEnabled && vehicleRoleQuestion?AgentConversationIntent.vehicleRoleAnswer(body):null;
            boolean vehicleFollowup=scripted==null && !interviewing && commandsEnabled && pendingVehicleRole!=null && !grounded && Set.of("CHAT","DESTINATION").contains(meaning.intent());
            if(answeredRole!=null || vehicleFollowup)meaning=new AgentConversationIntent.Meaning("VEHICLE",answeredRole!=null?answeredRole:pendingVehicleRole,"ride","REQUESTED");
            if(commandsEnabled && meaning.intent().equals("VEHICLE"))meaning=new AgentConversationIntent.Meaning("VEHICLE",rideRole(me,meaning.role()),"ride",meaning.state());
            // "같이 가자" / "따라와" / "이리 와" and any other follow wording are done at once, never asked back.
            boolean call=scripted==null && !interviewLine && (AgentConversationIntent.call(body) || demo() && body.isBlank());
            // "낚시하자" / "게임 같이 하자": the resident comes along and keeps following (it joins the activity where the user does it).
            String together=meaning.intent().equals("ACTIVITY")?meaning.activity():null;
            boolean followRequest=!muted && commandsEnabled && !interviewLine && nameAsk==null && !Set.of("DESTINATION","VEHICLE").contains(meaning.intent())
                    && (call || !grounded && ((!demo() && meaning.intent().equals("FOLLOW")) || together!=null || scripted==null && AgentConversationIntent.explicitFollow(body)));
            if(followRequest){meaning=new AgentConversationIntent.Meaning("FOLLOW","companion","follow","REQUESTED");grounded=false;}
            boolean command=!muted && nameAsk==null && !interviewLine && commandsEnabled && (meaning.intent().equals("DESTINATION")
                    || meaning.intent().equals("FOLLOW") && (confirmed || followRequest)
                    || meaning.intent().equals("VEHICLE") && (answeredRole!=null || vehicleFollowup || scripted!=null || AgentConversationIntent.explicitVehicle(body))
                    || scripted==null && meaning.intent().equals("CANCEL") && AgentConversationIntent.physicalCancel(body));
            Map<String,Object> interaction=null;
            String trust="none",source="prepared";
            String reply;
            Boolean emoted=null;
            if(interviewLine){
                // 확정 대사 (LLM 으로 다듬지 않음) + 감정표현은 버튼과 같은 실제 표현 · 낚시 선택은 시연 상태로만 남김
                reply=interviewed.reply();
                if(interviewed.emote()!=null)emoted=island.agentEmote(s.agent,interviewed.emote());
                if(interviewed.has(AgentDemoInterview.Intent.ACTIVITY))interview.chooseFishing(s.agent);
                meaning=new AgentConversationIntent.Meaning(interviewAside?"DEMO_ASIDE":"DEMO_INTERVIEW","none","none","UNDERSTOOD");
                by=interviewAside?"demo-interview-aside":"demo-interview";source="demo_script";trust="simulation";
            }
            else if(muted){
                reply="";meaning=new AgentConversationIntent.Meaning("CHAT","none","none","UNDERSTOOD");
                by="silent";source="demo_script";trust="simulation";
            }
            else if(nameAsk!=null){
                boolean self=nameAsk.equals("SELF");
                String remembered=self?null:knowledge.rememberedName(s.agent,me);
                reply=self?AgentConversationIntent.selfName(pair[1].name(),polite)
                        :AgentConversationIntent.userName(remembered!=null?remembered:pair[0].name(),remembered!=null,polite);
                synchronized(this){current(me,s,pair);s.selfNameAt=self?System.currentTimeMillis():0;}
                meaning=new AgentConversationIntent.Meaning(self?"SELF_NAME":"USER_NAME","none","none","UNDERSTOOD");
                by="name-prepared";source=self?"agent_profile":remembered!=null?"user_statement":"player_profile";trust=self || remembered==null?"observation":"claim";
            }
            else if(grounded || command)reply="";
            else if(scripted!=null){
                // 대본의 말만 하는 줄 (행동 없음), 또는 동행 기능이 꺼져 있어 행동 없이 답만 하는 경우.
                reply=scripted.reply();meaning=new AgentConversationIntent.Meaning("CHAT","none","none","UNDERSTOOD");
                by="demo-script";source="demo_script";trust="simulation";
            }
            else if(commandsEnabled && meaning.intent().equals("VEHICLE")){
                synchronized(this){current(me,s,pair);s.vehicleRoleQuestion=true;s.questionAt=System.currentTimeMillis();}
                reply=polite?"누가 운전할까요?":"누가 운전할까?";
                meaning=new AgentConversationIntent.Meaning("CLARIFY","none","ride","NEEDS_CONFIRMATION");
            }
            else if(demo()){
                var prepared=demoDialogue.reply(s.agent,body,null,System.currentTimeMillis());reply=prepared.text();
                if(prepared.category().equals("DOING") && knowledge.supports(body)){
                    var observed=knowledge.answer(s.agent,me,request.requestId(),body,polite,"",s.variant++,pair[1].place(),()->current(me,s,validate(me,s.agent)));
                    if(observed!=null && "observation".equals(observed.trust()))reply=observed.reply();
                }
                meaning=new AgentConversationIntent.Meaning(prepared.category(),"none","none","UNDERSTOOD");
                by=reply.isBlank()?"silent":"demo-template";source="demo_template";trust="simulation";
            }
            else if(body.isBlank() || !meaning.intent().equals("CHAT")) reply=AgentConversationIntent.prepared(meaning,polite,s.variant++);
            else {
                AgentConversationModel.Answer answer=null;String failure="MODEL_BUSY";
                boolean slot=false;
                try{slot=modelSlot.tryAcquire(MODEL_SLOT_WAIT_MS,TimeUnit.MILLISECONDS);}
                catch(InterruptedException interrupted){Thread.currentThread().interrupt();}
                if(slot)try {
                    List<String> context=new ArrayList<>(s.recent);
                    context.addAll(knowledge.context(s.agent,me,pair[1].place()));
                    answer=model.answer(body,persona(s.agent),List.copyOf(context),polite);
                    if(answer!=null && answer.code()!=null)failure=answer.code();
                }
                catch(ApiProblem problem){throw problem;}
                catch(RuntimeException broken){failure="MODEL_ERROR";log.warn("agent.conversation request={} target={} model failed",request.requestId(),s.agent,broken);}
                finally { modelSlot.release(); }
                if(answer==null || answer.code()!=null || !List.of("FOLLOW","VEHICLE").contains(answer.intent()) && (answer.reply()==null || answer.reply().isBlank())){
                    // Model busy, slow, offline or unusable: a short natural line keeps the conversation going (and is remembered as said).
                    log.info("agent.conversation request={} target={} model={} reply=fallback",request.requestId(),s.agent,failure);
                    reply=AgentConversationIntent.fallback(body,s.recent,s.variant++);
                    meaning=new AgentConversationIntent.Meaning("CHAT","none","none","UNDERSTOOD");by="fallback";
                }
                else if(commandsEnabled && List.of("FOLLOW","ACTIVITY").contains(answer.intent())) {
                    // The model heard "come with me": do it, never "같이 가자는 뜻인가요?".
                    meaning=new AgentConversationIntent.Meaning("FOLLOW","companion","follow","REQUESTED");command=true;reply="";by="model-classified-follow";
                } else if(commandsEnabled && "VEHICLE".equals(answer.intent())) {
                    // The model heard a ride ("내 차 타고 가자 ㅋㅋ"): the real ride steps follow, never "지금은 함께 움직이기 어려워요".
                    String role=AgentConversationIntent.vehicleRole(body);
                    meaning=new AgentConversationIntent.Meaning("VEHICLE",rideRole(me,role==null?"unspecified":role),"ride","REQUESTED");command=true;reply="";by="model-classified-vehicle";
                } else if(!List.of("CHAT","GREETING","CLARIFY").contains(answer.intent())) {
                    meaning=new AgentConversationIntent.Meaning(answer.intent(),"none","none","UNAVAILABLE");reply=AgentConversationIntent.prepared(meaning,polite,s.variant++);by="model-classified-prepared";
                } else {
                    meaning=new AgentConversationIntent.Meaning(answer.intent(),"none","none",answer.intent().equals("CLARIFY")?"NEEDS_CONFIRMATION":"UNDERSTOOD");
                    reply=answer.reply();by="model-generated";
                }
                if(!command && (reply==null || reply.isBlank())){reply=AgentConversationIntent.fallback(body,s.recent,s.variant++);by="fallback";}
            }
            reply=Island.cleanConversationText(reply);
            pair=validate(me,s.agent);current(me,s,pair);
            if(command){
                synchronized(this){current(me,s,pair);s.processed.add(request.requestId());s.confirmFollow=false;}
                // 시연 인터뷰 출발: 아직 부르지 않은 나현을 먼저 부르고(대화 계획) 아래 따라가기 요청이 그 계획을 이어받는다.
                boolean held=false;
                if(interviewDepart)synchronized(this){held=s.holdOff;s.holdOff=false;}
                if(held)try{interactions.pause(me,s.agent,s.id,pair[0],pair[1],()->current(me,s,validate(me,s.agent)));}
                catch(ApiProblem notYet){synchronized(this){s.holdOff=true;}throw notYet;}
                var active=Set.of("CANCEL","FOLLOW","DESTINATION").contains(meaning.intent())?interactions.current(me,s.agent):null;
                boolean open=active!=null && AgentInteractions.OPEN.contains(String.valueOf(active.get("status")));
                String activeMode=open?String.valueOf(active.get("mode")):"";
                boolean homeAsked=meaning.intent().equals("DESTINATION") && (AgentInteractionHomes.request(body) || homeQuestion);
                if(meaning.intent().equals("CANCEL")){
                    // "그만" / "됐어" stop a trip or ride, not the call itself: the call ends only with a goodbye.
                    if(open && !"conversation".equals(active.get("mode")))interaction=interactions.cancel(me,s.agent,()->current(me,s,validate(me,s.agent)));
                    else reply=AgentConversationIntent.prepared(meaning,polite,s.variant++);
                }
                else if(meaning.intent().equals("FOLLOW") && open && "follow".equals(activeMode) && together!=null)
                    reply=AgentConversationIntent.together(together);
                else if(meaning.intent().equals("FOLLOW") && open && "follow".equals(activeMode))
                    reply=polite?"네, 같이 가요.":"응, 같이 가자.";
                // "빨리 와" / "우리 집 가자" again while already going home together: never "이미 하는 일이 있어요".
                else if((meaning.intent().equals("FOLLOW") || homeAsked) && open && "home".equals(activeMode))
                    reply=polite?"네, 가고 있어요.":"응, 가고 있어.";
                else if(meaning.intent().equals("FOLLOW") && open && AgentInteractionVehicles.ride(activeMode))
                    reply=polite?"네, 같이 있어요.":"응, 같이 있어.";
                else if(meaning.intent().equals("VEHICLE")){
                    String role=meaning.role(),location=AgentConversationIntent.vehicleDestination(body);
                    boolean home="user_passenger".equals(role) && (AgentInteractionHomes.phrase(location) || homeQuestion);
                    var house=home?interactions.resolveHome(me,s.agent,location,homeOwner):null;
                    var destination="user_passenger".equals(role)?(house==null?interactions.destination(location):house.home()==null?null:interactions.homeDestination(house.home())):null;
                    if(RIDE_LATER.equals(role)){
                        // 시연: 아직 걷는 중 → 다음에 내 차를 몰면 탄다 (keepalive 의 rideWhenDriving)
                        synchronized(this){current(me,s,pair);s.rideWanted=System.currentTimeMillis();s.rideRefused=false;}
                        reply=polite?"좋아요. 차에 타서 기다려 주시면 같이 탈게요.":"좋아. 차에 타면 같이 탈게.";
                        meaning=new AgentConversationIntent.Meaning("VEHICLE","agent_passenger","ride","PENDING");
                    }else if(!Set.of("user_passenger","agent_passenger").contains(role)){
                        reply=polite?"누가 운전할까요?":"누가 운전할까?";
                        synchronized(this){current(me,s,pair);s.vehicleRoleQuestion=true;s.questionAt=System.currentTimeMillis();}
                        meaning=new AgentConversationIntent.Meaning("CLARIFY","none","ride","NEEDS_CONFIRMATION");
                    }else if("user_passenger".equals(role) && destination==null){
                        reply=house==null?(polite?"어디로 갈까요?":"어디로 갈까?"):house.reply();
                        synchronized(this){current(me,s,pair);if(house==null || house.state().equals("NEEDS_CONFIRMATION")){s.vehicleRole=role;s.homeQuestion=house!=null;s.homeOwner=house==null?null:house.owner();s.questionAt=System.currentTimeMillis();}}
                        meaning=new AgentConversationIntent.Meaning("CLARIFY",role,"ride",house==null?"NEEDS_CONFIRMATION":house.state());
                    }else try{
                        interaction=interactions.proposeVehicle(me,s.agent,s.id,request.requestId(),pair[0],pair[1],destination,role,()->current(me,s,validate(me,s.agent)));
                    }catch(ApiProblem missing){
                        // No car, no license, no seat: say why in a short line instead of failing the turn.
                        if(!AgentInteractionVehicles.reasonCode(missing.code()))throw missing;
                        reply=AgentInteractionVehicles.reason(missing.code(),"user_passenger".equals(role),polite);
                        meaning=new AgentConversationIntent.Meaning("VEHICLE",role,"ride","UNAVAILABLE");
                    }
                }
                else{
                    boolean home=AgentInteractionHomes.request(body) || homeQuestion && meaning.intent().equals("DESTINATION");
                    if(home){
                        var house=interactions.resolveHome(me,s.agent,body,homeOwner);
                        if(house.home()==null){
                            reply=house.reply();meaning=new AgentConversationIntent.Meaning("CLARIFY","companion","home",house.state());
                            synchronized(this){current(me,s,pair);s.homeQuestion=house.state().equals("NEEDS_CONFIRMATION");s.homeOwner=house.owner();s.questionAt=System.currentTimeMillis();}
                        }else interaction=interactions.proposeHome(me,s.agent,s.id,request.requestId(),pair[0],pair[1],house.home(),()->current(me,s,validate(me,s.agent)));
                    }else{
                    Map<String,Object> destination=meaning.intent().equals("DESTINATION")?interactions.destination(body):null;
                    if(meaning.intent().equals("DESTINATION") && destination==null){
                        reply=polite?"어느 장소로 갈까요?":"어느 장소로 갈까?";
                        synchronized(this){current(me,s,pair);s.destinationQuestion=true;s.questionAt=System.currentTimeMillis();}
                        meaning=new AgentConversationIntent.Meaning("CLARIFY","companion","travel","NEEDS_CONFIRMATION");
                    }else{
                        interaction=interactions.propose(me,s.agent,s.id,request.requestId(),pair[0],pair[1],destination,()->current(me,s,validate(me,s.agent)));
                        synchronized(this){current(me,s,pair);s.destinationQuestion=false;}
                    }
                    }
                }
                // "낚시하자" accepted as a follow: say yes to the activity itself, not only "지금 갈게요".
                boolean activityYes=interaction!=null && together!=null && meaning.intent().equals("FOLLOW") && AgentInteractions.OPEN.contains(String.valueOf(interaction.get("status")));
                if(interaction!=null){reply=activityYes?AgentConversationIntent.together(together):interaction.get("reply").toString();meaning=new AgentConversationIntent.Meaning(meaning.intent(),meaning.intent().equals("VEHICLE")?meaning.role():"companion",meaning.intent().equals("VEHICLE")?"ride":"follow",interaction.get("state").toString());}
                by="interaction-prepared";source="server_interaction";trust=interaction==null?"none":"observation";
                if(demo() && !interviewDepart && together!=null && !reply.isBlank())reply=demoDialogue.reply(s.agent,body,null,System.currentTimeMillis()).text();
                // 시연 대본: 실제 행동을 시작했으면(또는 이미 하는 중이면) 대본 답. 차가 없는 등 못 하는 이유는 그대로 말한다.
                if(scripted!=null && !"UNAVAILABLE".equals(meaning.state()) && !"CLARIFY".equals(meaning.intent())){reply=scripted.reply();by="demo-script";source="demo_script";trust="simulation";}
                pair=validate(me,s.agent);current(me,s,pair);
            }
            if(grounded){
                synchronized(this){current(me,s,pair);if(knowledge.mutates(body))s.processed.add(request.requestId());}
                UUID event=UUID.nameUUIDFromBytes((me+":"+s.id+":"+request.requestId()).getBytes(java.nio.charset.StandardCharsets.UTF_8));
                var answer=knowledge.answer(s.agent,me,event,body,polite,persona(s.agent),s.variant++,pair[1].place(),()->current(me,s,validate(me,s.agent)));
                reply=Island.cleanConversationText(answer.reply());
                meaning=new AgentConversationIntent.Meaning(answer.intent(),"none","none","UNDERSTOOD");
                trust=answer.trust();source=answer.source();by="grounded-prepared";
                pair=validate(me,s.agent);current(me,s,pair);
            }
            pair=validate(me,s.agent);current(me,s,pair);
            synchronized(this) {
                current(me,s,pair);
                if(grounded){
                    if(Set.of("MEMORY_WRITE","MEMORY_FORGET","MEMORY_CORRECT").contains(meaning.intent())){
                        s.recent.clear();s.replies.entrySet().removeIf(e->"grounded-prepared".equals(e.getValue().get("by")));
                    }
                }
                long now=System.currentTimeMillis(),spread=Math.max(0,replyDelayMaxMs-replyDelayMinMs);
                long delay=Math.max(0,replyDelayMinMs)+(spread>0?ThreadLocalRandom.current().nextLong(spread+1):0);
                long replyAt=Math.max(spokenAt+delay,now);
                if(s.lastReplyAt>0)replyAt=Math.max(replyAt,s.lastReplyAt+(delay>0?ORDER_GAP_MS:0));
                if(!reply.isBlank()){
                    if(!scheduleReply(me,s,pair,request.requestId(),reply,replyAt))throw fail(409,"SESSION_EXPIRED","대화 상대를 다시 선택해 주세요.");
                    s.lastReplyAt=replyAt;
                    s.recent.add("상대: "+body);s.recent.add("나: "+reply);while(s.recent.size()>20)s.recent.removeFirst();
                }
                Map<String,Object> result=new LinkedHashMap<>(Map.ofEntries(Map.entry("contract","agent-conversation-v1"),Map.entry("sessionId",s.id),Map.entry("requestId",request.requestId()),Map.entry("targetId",s.agent),Map.entry("text",text),Map.entry("reply",reply),Map.entry("intent",meaning.intent()),Map.entry("role",meaning.role()),Map.entry("activity",meaning.activity()),Map.entry("state",meaning.state()),Map.entry("by",by),Map.entry("trust",trust),Map.entry("source",source),Map.entry("latencyMs",System.currentTimeMillis()-started),Map.entry("replyAt",replyAt),Map.entry("replyDelayMs",Math.max(0,replyAt-spokenAt))));
                if(interaction!=null)result.put("interaction",interaction);
                if(reply.isBlank())result.put("silent",true);
                if(interviewing)result.put("demoIntents",interviewed.intents().stream().map(Enum::name).toList());
                if(emoted!=null){result.put("emote",interviewed.emote());result.put("emoted",emoted);}
                s.processed.add(request.requestId());
                // Grounded lookups must be read anew after correction/admin deletion, not replayed from a text cache.
                if(!grounded && !command)s.replies.put(request.requestId(),result);
                while(s.replies.size()>20)s.replies.remove(s.replies.keySet().iterator().next());
                log.info("agent.conversation request={} target={} intent={} by={} ms={}",request.requestId(),s.agent,meaning.intent(),by,System.currentTimeMillis()-started);
                return result;
            }
        } catch(ApiProblem problem) {
            log.info("agent.conversation request={} target={} result={} ms={}",request.requestId(),s.agent,problem.code(),System.currentTimeMillis()-started);
            throw problem;
        } finally {
            boolean closed;
            synchronized(this){s.inflight.remove(request.requestId());closed=sessions.get(me)!=s;}
            if(closed && interactions.enabled())interactions.cancelPending(me,s.id);
        }
    }
    /** Publish now when due, otherwise at replyAt; a reply whose conversation ended or switched target is dropped. */
    private boolean scheduleReply(UUID me,Session s,ConversationResident[] pair,UUID requestId,String reply,long replyAt) {
        long wait=replyAt-System.currentTimeMillis();
        if(wait<=0)return publishReply(me,s,pair,requestId,reply);
        replyClock.schedule(()->{
            try{if(!publishReply(me,s,pair,requestId,reply))log.info("agent.conversation request={} target={} reply=dropped",requestId,s.agent);}
            catch(RuntimeException e){log.info("agent.conversation request={} target={} reply=dropped cause={}",requestId,s.agent,e.toString());}
        },wait,TimeUnit.MILLISECONDS);
        return true;
    }
    private synchronized boolean publishReply(UUID me,Session s,ConversationResident[] pair,UUID requestId,String reply) {
        if(sessions.get(me)!=s || System.currentTimeMillis()-s.touched>TTL)return false;
        return island.conversationSay(pair[0],pair[1],requestId,true,reply,requestId);
    }
    private String persona(UUID id) {
        String raw=db.sql("SELECT c.card::text FROM agent_cards c JOIN auth_identities ai ON ai.provider='LOCAL' AND ai.provider_subject=c.login_id JOIN players p ON p.account_id=ai.account_id WHERE p.id=? AND c.enabled")
                .param(id).query(String.class).optional().orElse("{}");
        var node=json.readTree(raw);return node.path("summary").asString("")+" / "+node.path("speech").asString("");
    }
}
