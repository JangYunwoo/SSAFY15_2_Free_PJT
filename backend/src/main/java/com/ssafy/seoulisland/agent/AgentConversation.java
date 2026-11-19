package com.ssafy.seoulisland.agent;

import java.util.*;
import java.util.concurrent.*;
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
     * Safety net for a user who leaves without a goodbye, so a called resident is not held forever.
     * The conversation (and the follow) ends after the user has been away (tab hidden, 💤) this long ...
     */
    static final long SAFETY_AWAY_END_MS=5*60_000;
    /** ... or has neither spoken to the resident nor moved for this long. */
    static final long SAFETY_IDLE_END_MS=10*60_000;
    /** Movement smaller than this (metres) is not activity. */
    static final double SAFETY_MOVE_M=0.5;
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
    private StairsRelayService stairs;
    private RacingRoomService racingRooms;
    @org.springframework.beans.factory.annotation.Autowired(required=false) void stairs(StairsRelayService value){stairs=value;}
    @org.springframework.beans.factory.annotation.Autowired(required=false) void racingRooms(RacingRoomService value){racingRooms=value;}
    /** Residents invited to a stairs game (4-1): busy for others, and the owner's conversation survives the game. */
    private AgentStairsHolds holds=new AgentStairsHolds();
    @org.springframework.beans.factory.annotation.Autowired(required=false) void stairsHolds(AgentStairsHolds value){if(value!=null)holds=value;}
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
        /** Home visit: when the user and the resident stopped being in one place (one already inside / outside), 0 when together. */
        long apartSince;
        /** When the conversation came out of a visited home with the user (the resident's call may briefly be unavailable then). */
        long homeLeftAt;
        /** When the user went into the 63-building game room (0 when not there): they may invite this resident from there. */
        long stairsSince;
        /** The ride (car) plan whose end already started a quiet re-call. */
        Object rideEnded;
        List<String> recent=new ArrayList<>();
        LinkedHashMap<UUID,Map<String,Object>> replies=new LinkedHashMap<>();
        Set<UUID> processed=new HashSet<>();
        boolean scripted;
    }
    public AgentConversation(Island island, AgentAccounts accounts, AgentChatTurns turns, PropertyVisits visits,
            AgentConversationModel model, JdbcClient db, JsonMapper json, AgentConversationKnowledge knowledge,AgentInteractions interactions) {
        this.island=island;this.accounts=accounts;this.turns=turns;this.visits=visits;this.model=model;this.db=db;this.json=json;this.knowledge=knowledge;this.interactions=interactions;
    }
    public record Open(UUID targetId) {}
    public record Address(String text) {}
    public record Turn(UUID sessionId, UUID requestId, String text) {}
    public record Close(UUID sessionId) {}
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
            boolean connected=live.stream().anyMatch(r->r.playerId().equals(e.getKey()) && r.connection().equals(s.userConnection) && r.place().equals(s.place))
                    && live.stream().anyMatch(r->r.playerId().equals(s.agent) && r.connection().equals(s.agentConnection) && r.place().equals(s.place));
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
        if(now-s.activeAt>=SAFETY_IDLE_END_MS)return "IDLE";
        return null;
    }
    public Map<String,Object> open(UUID me,Open request) {
        if (request==null) throw fail(400,"INVALID_REQUEST","대상을 선택해 주세요.");
        var pair=validate(me,request.targetId());
        UUID invitedBy=holds.holder(request.targetId());
        if(invitedBy!=null && !invitedBy.equals(me))throw busy(pair[1],"지금 63빌딩 경기에 가는 중이에요.");
        Session previous;Map<String,Object> result;
        synchronized(this) {
            expire();
            boolean occupied=sessions.entrySet().stream().anyMatch(e -> !e.getKey().equals(me) && e.getValue().agent.equals(request.targetId())
                    && pair[1].connection().equals(e.getValue().agentConnection)
                    && island.conversationResidents().stream().anyMatch(r -> r.playerId().equals(e.getKey()) && r.connection().equals(e.getValue().userConnection)));
            if(occupied)throw busy(pair[1],"지금 다른 사람이랑 얘기 중이에요.");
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
        if(previous!=null && interactions.enabled())interactions.cancelPending(me,previous.id);
        if(interactions.enabled()){
            var active=interactions.current(me,request.targetId());
            result=new LinkedHashMap<>(result);
            if(active!=null && !(Boolean.TRUE.equals(active.get("stopped")) && Set.of("CANCELLED","FAILED","DONE","DECLINED").contains(active.get("status"))))result.put("interaction",active);
            else {
                UUID session=UUID.fromString(result.get("sessionId").toString());
                try {result.put("interaction",interactions.pause(me,request.targetId(),session,pair[0],pair[1],()->{
                    Session current; synchronized(this){current=sessions.get(me);}
                    if(current==null || !current.id.equals(session))throw fail(409,"SESSION_EXPIRED","대화 상대를 다시 선택해 주세요.");
                    current(me,current,validate(me,current.agent));
                }));}
                catch(ApiProblem unavailable){result.put("pauseError",unavailable.getMessage());}
            }
        }
        return result;
    }
    /**
     * 시연자가 나현을 더블클릭했을 때의 무대용 동행 시작.
     * 일반 대화 세션과 같은 수명·권한·연결 검사를 쓰되, 채팅·LLM 추론은 만들지 않는다.
     */
    public Map<String,Object> startScriptedFollow(UUID me) {
        if(!interactions.enabled()) throw fail(409,"INTERACTION_UNAVAILABLE","지금은 함께 움직이기 어려워요.");
        UUID target=db.sql("""
                SELECT p.id FROM players p
                  JOIN auth_identities ai ON ai.account_id=p.account_id AND ai.provider='LOCAL'
                  JOIN agent_cards c ON c.login_id=ai.provider_subject AND c.enabled
                 WHERE c.login_id=?
                """).param(ScriptedCompanionPolicy.NAHYUN_LOGIN_ID).query(UUID.class).optional()
                .orElseThrow(()->fail(404,"AGENT_NOT_FOUND","나현을 찾지 못했어요."));
        ConversationResident[] pair=validate(me,target);
        Session previous;
        Session current;
        synchronized(this) {
            expire();
            Session existing=sessions.get(me);
            if(existing!=null && existing.agent.equals(target)) {
                current(me,existing,pair);
                current=existing;
                previous=null;
            } else {
                if(existing==null && sessions.size()>=1024) throw fail(429,"CHAT_BUSY","잠시 뒤 다시 시도해 주세요.");
                current=new Session(); current.agent=target; current.userConnection=pair[0].connection();
                current.agentConnection=pair[1].connection(); current.place=pair[0].place();
                current.lastX=pair[0].x(); current.lastZ=pair[0].z(); current.lastPlace=pair[0].place();
                previous=sessions.put(me,current);
            }
            current.scripted=true;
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
        result.put("interaction",interaction);
        return result;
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
        UUID target=scriptedCompanion();
        ConversationResident[] pair=validate(me,target);
        synchronized(this) {
            Session session=sessions.get(me);
            if(session==null || !session.agent.equals(target)) throw fail(409,"SESSION_EXPIRED","나현을 먼저 더블클릭해 동행을 시작해 주세요.");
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
    private UUID scriptedAgentInSession(UUID me){
        synchronized(this){
            Session session=sessions.get(me);long now=System.currentTimeMillis();
            if(session==null || !session.scripted || !session.agent.equals(scriptedCompanion()) || now-session.touched>TTL)
                throw fail(409,"SESSION_EXPIRED","나현을 먼저 더블클릭해 동행을 시작해 주세요.");
            session.touched=now;session.activeAt=now;
            return session.agent;
        }
    }
    /** Put only the presentation companion into the present 63-building room as a server-controlled runner. */
    public Map<String,Object> startScriptedStairs(UUID me){
        if(stairs==null)throw fail(409,"INTERACTION_UNAVAILABLE","지금은 63빌딩 방에 함께 들어가기 어려워요.");
        return stairs.joinScriptedCompanion(me,scriptedAgentInSession(me),"나현");
    }
    /** Put only the presentation companion into the present arcade racing room as a server-controlled driver. */
    public Map<String,Object> startScriptedRace(UUID me){
        if(racingRooms==null)throw fail(409,"INTERACTION_UNAVAILABLE","지금은 레이싱 방에 함께 들어가기 어려워요.");
        return racingRooms.joinScriptedCompanion(me,scriptedAgentInSession(me),"나현");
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
        var candidates=agents(all).stream().filter(a -> near(u,a))
                .filter(a -> !u.place().startsWith("space:") || (visits.present(me,UUID.fromString(u.place().substring(6))) && visits.present(a.playerId(),UUID.fromString(u.place().substring(6))))).toList();
        var called=candidates.stream().filter(a -> AgentConversationIntent.addressed(text,a.name())).toList();
        if (called.isEmpty()) return Map.of("handled",false);
        long mentioned=candidates.stream().filter(a -> AgentConversationIntent.mentions(text,a.name())).count();
        if (called.size()!=1 || mentioned!=1) throw fail(409,"AMBIGUOUS_AGENT","대화할 AI 한 명을 선택해 주세요.");
        Map<String,Object> result=new LinkedHashMap<>(open(me,new Open(called.getFirst().playerId())));result.put("handled",true);return result;
    }
    public void close(UUID me,Close request) {
        UUID removed=null;
        synchronized(this){
            Session s=sessions.get(me);
            if(s!=null && request!=null && s.id.equals(request.sessionId())){sessions.remove(me);removed=s.id;}
        }
        if(removed!=null && interactions.enabled())interactions.cancelPending(me,removed);
    }
    public Map<String,Object> keepalive(UUID me,Close request){
        Session s; synchronized(this){s=sessions.get(me);}
        if(s==null || request==null || !s.id.equals(request.sessionId()))throw fail(409,"SESSION_EXPIRED","대화 상대를 다시 선택해 주세요.");
        // 63빌딩 경기 (4-1): the partner invited by this user is on its way / playing. The conversation waits quietly.
        if(me.equals(holds.holder(s.agent))){synchronized(this){s.touched=System.currentTimeMillis();}return Map.of("sessionId",s.id);}
        if(holds.rejoinDue(me,s.agent))return rejoinAfterStairs(me,s);
        var together=together(me,s);
        synchronized(this){s.touched=System.currentTimeMillis();}
        Map<String,Object> result=new LinkedHashMap<>();result.put("sessionId",s.id);
        if(together==null){
            // One of them already went into (or out of) the home: the conversation waits for the other a moment.
            if(interactions.enabled()){var action=interactions.current(me,s.agent);if(action!=null)result.put("interaction",action);}
            return result;
        }
        if(interactions.enabled())interactions.touchConversation(me,s.agent,s.id,()->current(me,s,validate(me,s.agent)));
        if(interactions.enabled()){
            var action=interactions.current(me,s.agent);
            if(action!=null && !(Boolean.TRUE.equals(action.get("stopped")) && Set.of("CANCELLED","DONE","DECLINED").contains(action.get("status")))){
                result.put("interaction",action);
                if("FAILED".equals(action.get("status")))result.put("pauseError","REQUEST_EXPIRED".equals(action.get("reason"))
                        ?"지금은 바로 올 수 없대요. 잠시 뒤 다시 불러 주세요.":"가까이 가는 중 문제가 생겼어요. 다시 부르면 한 번 더 시도할게요.");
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
                if(!leavingHome)result.put("pauseError",unavailable.getMessage());
            }
        }
        return result;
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
        if(!"unspecified".equals(role))return role;
        var mine=island.conversationVehicle(me);
        return mine!=null && mine.on() && mine.driving() && mine.driver()==null && me.equals(mine.owner())?"agent_passenger":role;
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
            if(!"AGENT_NOT_NEAR".equals(apart.code()) || !inTransit(me,s))throw apart;
            return null;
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
        if(s==null || request==null || !s.id.equals(request.sessionId()))throw fail(409,"SESSION_EXPIRED","대화 상대를 다시 선택해 주세요.");
        if(request.requestId()==null || request.text()==null || request.text().isBlank() || request.text().length()>300)
            throw fail(400,"INVALID_REQUEST","말은 1~300자로 입력해 주세요.");
        String text=Island.cleanConversationText(request.text());
        var pair=together(me,s);
        if(pair==null)throw fail(409,"AGENT_MOVING","같이 이동하는 중이에요. 잠깐 뒤에 말해 주세요.");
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
            if(AgentConversationIntent.farewell(body,s.recent)) {
                // A goodbye needs no answer: the resident simply leaves, and any reply still waiting is dropped.
                s.processed.add(requestId);sessions.remove(me);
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
            if(interactions.enabled()){interactions.cancelPending(me,s.id);interactions.cancelOpen(me,s.agent);}
            Map<String,Object> ended=new LinkedHashMap<>(Map.of("contract","agent-conversation-v1","sessionId",s.id,"requestId",requestId,"targetId",s.agent,
                    "text",text,"reply","","intent","FAREWELL","state","UNDERSTOOD","by","farewell"));
            ended.put("ended",true);return ended;
        }
        try { return work.get(TURN_WAIT_SECONDS,TimeUnit.SECONDS); }
        catch(ExecutionException failed) {
            if(failed.getCause() instanceof RuntimeException runtime)throw runtime;
            throw fail(503,"MODEL_BUSY","다시 말해 주세요.");
        }
        catch(TimeoutException late){throw fail(503,"MODEL_BUSY","답변이 늦어지고 있어요. 잠시 뒤 다시 보내 주세요.");}
        catch(InterruptedException interrupted){Thread.currentThread().interrupt();throw fail(503,"MODEL_BUSY","다시 말해 주세요.");}
    }
    private Map<String,Object> turnOrdered(UUID me,Turn request,String text,Session s,long spokenAt) {
        long started=System.currentTimeMillis();String by="prepared";
        try {
            var pair=validate(me,s.agent);current(me,s,pair);
            String body=AgentConversationIntent.withoutVocative(text,pair[1].name());
            var meaning=AgentConversationIntent.of(body);boolean polite=!turns.relation(s.agent,me,false).tone().equals("casual");
            String nameAsk;
            synchronized(this){nameAsk=AgentConversationIntent.nameQuestion(body,System.currentTimeMillis()-s.selfNameAt<SELF_NAME_FOLLOWUP_MS);}
            boolean grounded=nameAsk==null && knowledge.supports(body);
            boolean commandsEnabled=interactions.enabled();
            boolean confirmFollow,destinationQuestion;
            boolean vehicleRoleQuestion,homeQuestion;String pendingVehicleRole;UUID homeOwner;
            synchronized(this){current(me,s,pair);boolean fresh=System.currentTimeMillis()-s.questionAt<30_000;confirmFollow=fresh && s.confirmFollow;destinationQuestion=fresh && s.destinationQuestion;vehicleRoleQuestion=fresh && s.vehicleRoleQuestion;pendingVehicleRole=fresh?s.vehicleRole:null;homeQuestion=fresh && s.homeQuestion;homeOwner=fresh?s.homeOwner:null;s.confirmFollow=false;s.destinationQuestion=false;s.vehicleRoleQuestion=false;s.vehicleRole=null;s.homeQuestion=false;s.homeOwner=null;}
            boolean confirmed=commandsEnabled && confirmFollow && body.matches("(?:응|그래|좋아|맞아|네|예)[.!?~]*");
            // A new unambiguous server-known destination replaces a pending house clarification.
            if(commandsEnabled && homeQuestion && interactions.destination(AgentConversationIntent.vehicleDestination(body))!=null){homeQuestion=false;homeOwner=null;destinationQuestion=true;}
            if(confirmed)meaning=new AgentConversationIntent.Meaning("FOLLOW","companion","follow","REQUESTED");
            if(commandsEnabled && destinationQuestion && !grounded && meaning.intent().equals("CHAT"))meaning=new AgentConversationIntent.Meaning("DESTINATION","companion","travel","NEEDS_CONFIRMATION");
            if(commandsEnabled && !grounded && (AgentInteractionHomes.request(body) || homeQuestion && Set.of("CHAT","DESTINATION").contains(meaning.intent())))meaning=new AgentConversationIntent.Meaning("DESTINATION","companion","home","REQUESTED");
            String answeredRole=commandsEnabled && vehicleRoleQuestion?AgentConversationIntent.vehicleRoleAnswer(body):null;
            boolean vehicleFollowup=commandsEnabled && pendingVehicleRole!=null && !grounded && Set.of("CHAT","DESTINATION").contains(meaning.intent());
            if(answeredRole!=null || vehicleFollowup)meaning=new AgentConversationIntent.Meaning("VEHICLE",answeredRole!=null?answeredRole:pendingVehicleRole,"ride","REQUESTED");
            if(commandsEnabled && meaning.intent().equals("VEHICLE"))meaning=new AgentConversationIntent.Meaning("VEHICLE",rideRole(me,meaning.role()),"ride",meaning.state());
            // "같이 가자" / "따라와" / "이리 와" and any other follow wording are done at once, never asked back.
            boolean call=AgentConversationIntent.call(body);
            boolean followRequest=commandsEnabled && nameAsk==null && !Set.of("DESTINATION","VEHICLE").contains(meaning.intent())
                    && (call || !grounded && (meaning.intent().equals("FOLLOW") || AgentConversationIntent.explicitFollow(body)));
            if(followRequest){meaning=new AgentConversationIntent.Meaning("FOLLOW","companion","follow","REQUESTED");grounded=false;}
            boolean command=nameAsk==null && commandsEnabled && (meaning.intent().equals("DESTINATION")
                    || meaning.intent().equals("FOLLOW") && (confirmed || followRequest)
                    || meaning.intent().equals("VEHICLE") && (answeredRole!=null || vehicleFollowup || AgentConversationIntent.explicitVehicle(body))
                    || meaning.intent().equals("CANCEL") && AgentConversationIntent.physicalCancel(body));
            Map<String,Object> interaction=null;
            String trust="none",source="prepared";
            String reply;
            if(nameAsk!=null){
                boolean self=nameAsk.equals("SELF");
                String remembered=self?null:knowledge.rememberedName(s.agent,me);
                reply=self?AgentConversationIntent.selfName(pair[1].name(),polite)
                        :AgentConversationIntent.userName(remembered!=null?remembered:pair[0].name(),remembered!=null,polite);
                synchronized(this){current(me,s,pair);s.selfNameAt=self?System.currentTimeMillis():0;}
                meaning=new AgentConversationIntent.Meaning(self?"SELF_NAME":"USER_NAME","none","none","UNDERSTOOD");
                by="name-prepared";source=self?"agent_profile":remembered!=null?"user_statement":"player_profile";trust=self || remembered==null?"observation":"claim";
            }
            else if(grounded || command)reply="";
            else if(commandsEnabled && meaning.intent().equals("VEHICLE")){
                synchronized(this){current(me,s,pair);s.vehicleRoleQuestion=true;s.questionAt=System.currentTimeMillis();}
                reply=polite?"누가 운전할까요?":"누가 운전할까?";
                meaning=new AgentConversationIntent.Meaning("CLARIFY","none","ride","NEEDS_CONFIRMATION");
            }
            else if(body.isBlank() || !meaning.intent().equals("CHAT")) reply=AgentConversationIntent.prepared(meaning,polite,s.variant++);
            else {
                try{if(!modelSlot.tryAcquire(5,TimeUnit.SECONDS))throw fail(503,"MODEL_BUSY","답변이 밀리고 있어요. 잠시 뒤 다시 보내 주세요.");}
                catch(InterruptedException interrupted){Thread.currentThread().interrupt();throw fail(503,"MODEL_BUSY","다시 말해 주세요.");}
                AgentConversationModel.Answer answer;
                try {
                    List<String> context=new ArrayList<>(s.recent);
                    context.addAll(knowledge.context(s.agent,me,pair[1].place()));
                    answer=model.answer(body,persona(s.agent),List.copyOf(context),polite);
                }
                finally { modelSlot.release(); }
                if(answer.code()!=null)throw fail(503,answer.code(),"답이 늦어지고 있어요. 잠시 뒤 다시 말해 주세요.");
                if(commandsEnabled && "FOLLOW".equals(answer.intent())) {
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
                if(!command && (reply==null || reply.isBlank())) throw fail(503,"INVALID_OUTPUT","잠시 뒤 다시 얘기해 주세요.");
            }
            reply=Island.cleanConversationText(reply);
            pair=validate(me,s.agent);current(me,s,pair);
            if(command){
                synchronized(this){current(me,s,pair);s.processed.add(request.requestId());s.confirmFollow=false;}
                var active=Set.of("CANCEL","FOLLOW","DESTINATION").contains(meaning.intent())?interactions.current(me,s.agent):null;
                boolean open=active!=null && AgentInteractions.OPEN.contains(String.valueOf(active.get("status")));
                String activeMode=open?String.valueOf(active.get("mode")):"";
                boolean homeAsked=meaning.intent().equals("DESTINATION") && (AgentInteractionHomes.request(body) || homeQuestion);
                if(meaning.intent().equals("CANCEL")){
                    // "그만" / "됐어" stop a trip or ride, not the call itself: the call ends only with a goodbye.
                    if(open && !"conversation".equals(active.get("mode")))interaction=interactions.cancel(me,s.agent,()->current(me,s,validate(me,s.agent)));
                    else reply=AgentConversationIntent.prepared(meaning,polite,s.variant++);
                }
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
                    if(!Set.of("user_passenger","agent_passenger").contains(role)){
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
                if(interaction!=null){reply=interaction.get("reply").toString();meaning=new AgentConversationIntent.Meaning(meaning.intent(),meaning.intent().equals("VEHICLE")?meaning.role():"companion",meaning.intent().equals("VEHICLE")?"ride":"follow",interaction.get("state").toString());}
                by="interaction-prepared";source="server_interaction";trust=interaction==null?"none":"observation";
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
                if(!scheduleReply(me,s,pair,request.requestId(),reply,replyAt))throw fail(409,"SESSION_EXPIRED","대화 상대를 다시 선택해 주세요.");
                s.lastReplyAt=replyAt;
                s.recent.add("상대: "+body);s.recent.add("나: "+reply);while(s.recent.size()>20)s.recent.removeFirst();
                Map<String,Object> result=new LinkedHashMap<>(Map.ofEntries(Map.entry("contract","agent-conversation-v1"),Map.entry("sessionId",s.id),Map.entry("requestId",request.requestId()),Map.entry("targetId",s.agent),Map.entry("text",text),Map.entry("reply",reply),Map.entry("intent",meaning.intent()),Map.entry("role",meaning.role()),Map.entry("activity",meaning.activity()),Map.entry("state",meaning.state()),Map.entry("by",by),Map.entry("trust",trust),Map.entry("source",source),Map.entry("latencyMs",System.currentTimeMillis()-started),Map.entry("replyAt",replyAt),Map.entry("replyDelayMs",Math.max(0,replyAt-spokenAt))));
                if(interaction!=null)result.put("interaction",interaction);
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
