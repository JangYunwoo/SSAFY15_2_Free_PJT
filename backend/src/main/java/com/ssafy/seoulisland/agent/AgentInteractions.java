package com.ssafy.seoulisland.agent;

import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.island.Island.ConversationResident;
import com.ssafy.seoulisland.mvp.ApiProblem;
import tools.jackson.databind.json.JsonMapper;

/** Conversation admission/state only. Existing social-plan storage and the leased Life body execute it. */
@Service
public class AgentInteractions {
    static final Set<String> OPEN=Set.of("PROPOSED","ACCEPTED","MEETING","ACTIVE");
    /** A newer caller's call waits (quietly) for the previous companion plan of this resident to finish stopping. */
    static final String HANDOFF="AGENT_HANDOFF";
    /** A called resident that has not started coming tells the user after this long, and gives up after CALL_WAIT_LIMIT. */
    static final Duration CALL_WAIT_NOTICE=Duration.ofSeconds(15),CALL_WAIT_LIMIT=Duration.ofSeconds(90);
    /** A follow of a live conversation gets a fresh 15-minute expiry whenever less than this remains. */
    static final Duration FOLLOW_RENEW_BELOW=Duration.ofMinutes(10);
    /** 시연: 동행 중인 주민을 다시 더블클릭 → 동행을 끝내고 주민은 그 자리에 잠깐 멈춰 선다 (실행기 interaction.mjs). */
    public static final String RELEASED="RELEASED";
    /** 시연: 사용자가 끝인사로 동행을 끝냄 (실행기는 고정 낚시 주민을 바로 낚시 자리로 돌려보낸다. 그 밖의 끊김은 다시 부를 때까지 기다림) */
    public static final String FAREWELL="FAREWELL";
    static final Set<String> FAILURES=Set.of("REQUEST_EXPIRED","EXPIRED","DISCONNECTED","SPACE_CHANGED","PERMISSION_CHANGED",
            "LEASE_CHANGED","SESSION_CHANGED","BUSY","PATH_FAILED","TOO_FAR","PREEMPTED","NETWORK","INVALID_TARGET","STOPPED","VEHICLE_CHANGED","BOARDING_FAILED","ENTRY_FAILED","EXIT_FAILED","USER_LEFT","RELEASED",FAREWELL);
    private final JdbcClient db;
    private final Island island;
    private final AgentAccounts accounts;
    private final AgentLeases leases;
    private final AgentRoster roster;
    private final AgentChatTurns turns;
    private final ObjectProvider<AgentConversation> conversations;
    private final JsonMapper json;
    private final AgentInteractionVehicles transport;
    private final AgentInteractionHomes homes;
    @Value("${app.agents.conversation.interactions-enabled:false}") private boolean enabled;
    private Clock clock=Clock.systemUTC();
    /** 발표 시연: 동행 기능을 켜고, 게임 · 가게 · 집에 먼저 들어간 사용자를 주민이 섬에서 기다린다 (실패로 끝내지 않음). */
    private com.ssafy.seoulisland.demo.CompanionDemo demo=com.ssafy.seoulisland.demo.CompanionDemo.of(false);
    @org.springframework.beans.factory.annotation.Autowired(required=false) void demo(com.ssafy.seoulisland.demo.CompanionDemo value){if(value!=null)demo=value;}
    public AgentInteractions(JdbcClient db,Island island,AgentAccounts accounts,AgentLeases leases,AgentRoster roster,
            AgentChatTurns turns,ObjectProvider<AgentConversation> conversations,JsonMapper json,AgentInteractionVehicles transport,AgentInteractionHomes homes){
        this.db=db;this.island=island;this.accounts=accounts;this.leases=leases;this.roster=roster;this.turns=turns;this.conversations=conversations;this.json=json;
        this.transport=transport;
        this.homes=homes;
    }
    boolean enabled(){return enabled || demo.enabled();}
    boolean demo(){return demo.enabled();}
    AgentInteractionHomes.Resolution resolveHome(UUID user,UUID agent,String text,UUID owner){return homes.resolve(user,agent,text,owner);}
    Map<String,Object> resolveHomeSpace(UUID user,UUID agent,UUID space){return homes.resolveSpace(user,agent,space);}
    Map<String,Object> homeDestination(Map<String,Object> home){return homes.destination(home);}
    private boolean homeMode(Row r){return "home".equals(r.meta().get("mode"));}
    private boolean conversationMode(Row r){return "conversation".equals(r.meta().get("mode"));}
    /** "같이 가자" after a call: the resident keeps following the user anywhere on the same island, so distance never ends it. */
    private boolean followMode(Row r){return "follow".equals(r.meta().get("mode"));}
    private Instant proposedAt(Row r){
        Object at=r.meta().get("proposedAt");
        return at!=null?Instant.parse(at.toString()):Instant.parse(r.meta().get("admitUntil").toString()).minusSeconds(45);
    }
    private boolean callWaiting(Row r){return (conversationMode(r) || followMode(r)) && r.status().equals("PROPOSED") && !proposedAt(r).plus(CALL_WAIT_NOTICE).isAfter(clock.instant());}
    private boolean cleanupMode(Row r){return conversationMode(r) || homeMode(r) || AgentInteractionVehicles.ride(r.meta().get("mode").toString());}
    private boolean stopped(Row r){if(conversationMode(r))return Boolean.TRUE.equals(r.meta().get("stopped"));return homeMode(r)?homes.stopped(r.agent(),r.meta()):!AgentInteractionVehicles.ride(r.meta().get("mode").toString()) || transport.stopped(r.user(),r.agent(),r.meta());}
    void clock(Clock value){clock=value;}
    public record Report(Long fencingToken,String action,String reason) {}
    /** A resident currently walking with this player. Only ACTIVE follow plans may borrow the companion. */
    public record FollowingAgent(UUID id,String name) {}
    record Row(UUID id,UUID user,UUID agent,String status,Instant expires,Map<String,Object> meta) {}
    private ApiProblem problem(int status,String code,String message){return new ApiProblem(status,code,message);}
    private void requireEnabled(){if(!enabled())throw problem(409,"INTERACTION_UNAVAILABLE","지금은 함께 움직이기 어려워요.");}
    private void agentLock(UUID agent){db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(agent).query(UUID.class).single();}
    @SuppressWarnings("unchecked")
    private Row row(UUID id,boolean lock){
        return db.sql("SELECT id,creator_player_id,status,expires_at,interaction::text FROM agent_social_plans WHERE id=? AND interaction IS NOT NULL"+(lock?" FOR UPDATE":""))
                .param(id).query((rs,i)->{
                    Map<String,Object> meta=new LinkedHashMap<>(json.readValue(rs.getString(5),Map.class));
                    return new Row(rs.getObject(1,UUID.class),rs.getObject(2,UUID.class),UUID.fromString(meta.get("agentId").toString()),rs.getString(3),rs.getTimestamp(4).toInstant(),meta);
                }).optional().orElseThrow(()->problem(404,"INTERACTION_NOT_FOUND","동행 요청을 찾지 못했어요."));
    }
    private Row locked(UUID id){Row r=row(id,false);agentLock(r.agent());return row(id,true);}
    private void save(Row r,String status,String reason,boolean stopped){
        r.meta().put("reason",reason);
        r.meta().put("revision",((Number)r.meta().getOrDefault("revision",0)).longValue()+1);
        if(stopped)r.meta().put("stopped",true);
        db.sql("UPDATE agent_social_plans SET status=?,interaction=CAST(? AS jsonb),updated_at=? WHERE id=?")
                .params(status,json.writeValueAsString(r.meta()),Timestamp.from(clock.instant()),r.id()).update();
    }
    private void wake(UUID agent,UUID id){
        Runnable send=()->island.sendToPlayer(agent,Map.of("t","agent-interaction","planId",id.toString()));
        if(TransactionSynchronizationManager.isSynchronizationActive())TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization(){public void afterCommit(){send.run();}});
        else send.run();
    }
    private long token(UUID agent){
        var lease=leases.view(agent);
        if(lease==null || !Boolean.TRUE.equals(lease.get("active")))throw problem(409,"RUNNER_UNAVAILABLE","지금은 함께 움직이기 어려워요.");
        return ((Number)lease.get("token")).longValue();
    }
    private boolean available(UUID agent){return available(agent,false);}
    private boolean available(UUID agent,boolean conversation){
        return accounts.isAgent(agent) && (conversation || roster.dutyOf(agent).onDuty())
                && !db.sql("SELECT EXISTS(SELECT 1 FROM agent_runtime_controls WHERE player_id=? AND settings->>'enabled'='false')").param(agent).query(Boolean.class).single();
    }
    private String invalid(Row r,boolean starting){
        if(!conversationMode(r) && !r.expires().isAfter(clock.instant()))return "EXPIRED";
        if(r.status().equals("ACTIVE") && r.meta().get("seenAt")!=null && Instant.parse(r.meta().get("seenAt").toString()).isBefore(clock.instant().minusSeconds(10)))return "NETWORK";
        if(starting && !conversationMode(r) && !followMode(r) && Instant.parse(r.meta().get("admitUntil").toString()).isBefore(clock.instant()))return "REQUEST_EXPIRED";
        // A conversation call may wait for a safe stopping point, but never leaves the user waiting silently forever.
        if(starting && (conversationMode(r) || followMode(r)) && proposedAt(r).plus(CALL_WAIT_LIMIT).isBefore(clock.instant()))return "REQUEST_EXPIRED";
        if(conversationMode(r)){
            if(!conversations.getObject().pendingCurrent(r.user(),UUID.fromString(r.meta().get("sessionId").toString()),r.agent()))return "SESSION_CHANGED";
            if(Instant.parse(r.meta().get("conversationSeenAt").toString()).isBefore(clock.instant().minusSeconds(30)))return "NETWORK";
        }
        if(!available(r.agent(),conversationMode(r) || followMode(r)))return "STOPPED";
        long current;
        try{current=token(r.agent());}catch(ApiProblem absent){return "LEASE_CHANGED";}
        if(current!=((Number)r.meta().get("token")).longValue())return "LEASE_CHANGED";
        List<ConversationResident> live=island.conversationResidents();
        var user=live.stream().filter(x->x.playerId().equals(r.user()) && x.connection().equals(r.meta().get("userConnection"))).findFirst();
        var agent=live.stream().filter(x->x.playerId().equals(r.agent()) && x.connection().equals(r.meta().get("agentConnection"))).findFirst();
        if(user.isEmpty() || agent.isEmpty())return "DISCONNECTED";
        if(!homeMode(r) && !apart(r,user.get(),agent.get()) && (!"world".equals(user.get().place()) || !user.get().place().equals(agent.get().place())))return "SPACE_CHANGED";
        if(!island.conversationAllowed(r.user()) || !island.conversationAllowed(r.agent()) || turns.relation(r.agent(),r.user(),false).tone().equals("none"))return "PERMISSION_CHANGED";
        // A pending invitation must be accepted before leaving the conversation. Never compare room/world coordinates.
        if(starting && homeMode(r) && !joinInside(r.meta()) && (!user.get().place().equals("world") || !agent.get().place().equals("world")))return "SESSION_CHANGED";
        // A home visit (like following) has no distance limit: a resident far away first walks to the user, then to the home together.
        if(!conversationMode(r) && !followMode(r) && !homeMode(r) && Math.hypot(user.get().x()-agent.get().x(),user.get().z()-agent.get().z())>(starting?12:80))return "TOO_FAR";
        if(starting && !conversations.getObject().pendingCurrent(r.user(),UUID.fromString(r.meta().get("sessionId").toString()),r.agent()))return "SESSION_CHANGED";
        if(homeMode(r))return homes.invalid(r.user(),r.agent(),r.meta(),user.get(),agent.get(),clock.instant());
        if(AgentInteractionVehicles.ride(r.meta().get("mode").toString())){
            String reason=transport.invalid(r.user(),r.agent(),r.meta());if(reason!=null)return reason;
            Object destination=r.meta().get("destination");
            if(destination instanceof Map<?,?> d && d.get("home") instanceof Map<?,?> h){
                @SuppressWarnings("unchecked") Map<String,Object> home=(Map<String,Object>)h;
                if(!homes.valid(r.user(),r.agent(),home))return "PERMISSION_CHANGED";
            }
        }
        return null;
    }
    /**
     * 시연: 부른 사람이 게임 · 가게 · 집 · 실내로 먼저 들어가도 대화 · 동행은 끝나지 않는다. 주민은 섬에서 기다렸다가 나오면 다시 따라간다.
     * (주민 화면 연출은 사용자 화면이 맡는다 — 게임 속 가상 참가자, 가게 안 분신)
     */
    boolean apart(Row r,ConversationResident user,ConversationResident agent){
        return demo.enabled() && (conversationMode(r) || followMode(r)) && "world".equals(agent.place()) && !"world".equals(user.place());
    }
    private Row check(Row r){
        if(Set.of("CANCELLED","FAILED").contains(r.status()) && cleanupMode(r)
                && !Boolean.TRUE.equals(r.meta().get("stopped")) && stopped(r)){
            save(r,r.status(),Objects.toString(r.meta().get("reason"),"STOPPED"),true);r=row(r.id(),false);
        }
        if(OPEN.contains(r.status())){
            Object transitionBefore=r.meta().get("homeTransitionAt");
            String reason=invalid(r,r.status().equals("PROPOSED"));
            if(reason!=null){save(r,reason.equals("USER_LEFT")?"CANCELLED":"FAILED",reason,r.status().equals("PROPOSED"));wake(r.agent(),r.id());return row(r.id(),false);}
            if(!Objects.equals(transitionBefore,r.meta().get("homeTransitionAt"))){save(r,r.status(),null,false);r=row(r.id(),false);}
            if(r.status().equals("ACTIVE") && homeMode(r)){
                var state=homes.state(r.user(),r.agent(),r.meta());String phase=Boolean.TRUE.equals(state.get("inside"))?"INSIDE":Boolean.TRUE.equals(state.get("userInside"))?"ENTERING":"OUTSIDE";
                if(!phase.equals(r.meta().get("homePhase"))){r.meta().put("homePhase",phase);if(phase.equals("INSIDE"))r.meta().put("homeEntered",true);save(r,r.status(),null,false);r=row(r.id(),false);}
            }
            if(r.status().equals("ACTIVE") && AgentInteractionVehicles.ride(r.meta().get("mode").toString())){
                boolean seated=Boolean.TRUE.equals(transport.state(r.user(),r.agent(),r.meta()).get("seated"));
                String phase=seated?"BOARDED":Boolean.TRUE.equals(r.meta().get("boarded"))?"ALIGHTED":"WAITING";
                if(!phase.equals(r.meta().get("ridePhase"))){if(seated)r.meta().put("boarded",true);r.meta().put("ridePhase",phase);save(r,r.status(),null,false);r=row(r.id(),false);}
            }
            if(r.status().equals("ACTIVE") && db.sql("SELECT EXISTS(SELECT 1 FROM agent_action_runs WHERE player_id=? AND correlation_id=? AND activity='interaction' AND status IN ('DONE','FAILED','CANCELLED'))")
                    .params(r.agent(),r.id()).query(Boolean.class).single()){
                save(r,"FAILED","STOPPED",stopped(r));return row(r.id(),false);
            }
        }
        return r;
    }
    private UUID latest(UUID user,UUID agent,boolean open){
        return db.sql("SELECT id FROM agent_social_plans WHERE creator_player_id=? AND interaction->>'agentId'=?"+
                (open?" AND (status IN ('PROPOSED','ACCEPTED','MEETING','ACTIVE') OR (status='CANCELLED' AND interaction->>'stopped'='false') OR (status='FAILED' AND (interaction->>'mode' LIKE 'ride_%' OR interaction->>'mode' IN ('home','conversation')) AND interaction->>'stopped'='false'))":"")+" ORDER BY created_at DESC,id DESC LIMIT 1")
                .params(user,agent.toString()).query(UUID.class).optional().orElse(null);
    }
    /** Only the server gazetteer resolves names; no user/model coordinate or identifier is accepted. */
    Map<String,Object> destination(String text){
        String name=text.strip().replaceFirst("^(?:우리\\s*|같이\\s*)","").replaceFirst("(?:으로|로|에)?\\s*(?:같이\\s*)?(?:가자|갈래|가\\s*줘)[.!?~]*$","").strip();
        if(!name.matches(".*[\\p{L}\\p{N}].*") || name.matches(".*(?:집|거기|저기|여기|어디).*"))return null;
        var matches=db.sql("SELECT place_code,display_name,center_x,center_z,discovery_radius FROM story_discoverable_places WHERE display_name ILIKE ? OR place_code=? ORDER BY place_code LIMIT 2")
                .params("%"+name.replace("\\","\\\\").replace("%","\\%").replace("_","\\_")+"%",name)
                .query((rs,i)->Map.<String,Object>of("code",rs.getString(1),"name",rs.getString(2),"x",rs.getDouble(3),"z",rs.getDouble(4),"radius",Math.min(12,rs.getDouble(5)))).list();
        return matches.size()==1?matches.getFirst():null;
    }
    @Transactional
    public Map<String,Object> propose(UUID user,UUID agent,UUID session,UUID request,ConversationResident u,ConversationResident a,Map<String,Object> destination,Runnable authorize){
        return proposeInternal(user,agent,session,request,u,a,destination,null,null,false,authorize);
    }
    @Transactional
    public Map<String,Object> proposeVehicle(UUID user,UUID agent,UUID session,UUID request,ConversationResident u,ConversationResident a,Map<String,Object> destination,String role,Runnable authorize){
        if("user_passenger".equals(role) && destination==null)throw problem(409,"DESTINATION_REQUIRED","어디로 갈지 먼저 알려 주세요.");
        return proposeInternal(user,agent,session,request,u,a,destination,role,null,false,authorize);
    }
    @Transactional
    public Map<String,Object> proposeHome(UUID user,UUID agent,UUID session,UUID request,ConversationResident u,ConversationResident a,Map<String,Object> home,Runnable authorize){
        return proposeInternal(user,agent,session,request,u,a,homes.destination(home),null,home,false,authorize);
    }
    @Transactional
    public Map<String,Object> pause(UUID user,UUID agent,UUID session,ConversationResident u,ConversationResident a,Runnable authorize){
        requireEnabled();agentLock(agent);authorize.run();
        UUID existing=latest(user,agent,true);
        if(existing!=null){
            Row r=check(row(existing,true));
            if(OPEN.contains(r.status()) || !Boolean.TRUE.equals(r.meta().get("stopped")))
                return view(r,AgentConversation.POLITE);
        }
        // A new hold after an acknowledged action cancellation is not a replay of that action.
        return proposeInternal(user,agent,session,UUID.randomUUID(),u,a,null,null,null,true,authorize);
    }
    @Transactional
    public void touchConversation(UUID user,UUID agent,UUID session,Runnable authorize){
        agentLock(agent);authorize.run();UUID id=latest(user,agent,true);if(id==null)return;
        Row r=check(row(id,true));
        if(conversationMode(r) && OPEN.contains(r.status()) && session.toString().equals(r.meta().get("sessionId"))){
            r.meta().put("conversationSeenAt",clock.instant().toString());save(r,r.status(),null,false);
        }
        // Following lasts until the goodbye: while the conversation is alive its follow never runs out of time.
        if(followMode(r) && OPEN.contains(r.status()) && session.toString().equals(r.meta().get("sessionId")) && r.expires().isBefore(clock.instant().plus(FOLLOW_RENEW_BELOW)))
            db.sql("UPDATE agent_social_plans SET expires_at=? WHERE id=?").params(Timestamp.from(clock.instant().plusSeconds(900)),r.id()).update();
    }
    /** 시연: 사용자가 먼저 들어가 있는 (누구의 집이든) 그 집으로 동행 주민이 따라 들어가는 집 방문. */
    private static boolean joinInside(Map<String,Object> meta){
        return meta.get("home") instanceof Map<?,?> h && Boolean.TRUE.equals(h.get("joinInside"));
    }
    /**
     * 시연: 따라오던 주민을 두고 사용자가 먼저 집(친구 집 포함)에 들어가면, 그 집 방문으로 이어서 문 앞까지 와서 따라 들어온다.
     * 이미 집 방문 · 차 타기 중이거나 집이 아닌 곳(가게 · 게임방)이면 아무것도 하지 않는다 (null).
     */
    @Transactional
    public Map<String,Object> joinHomeInside(UUID user,UUID agent,UUID session,ConversationResident u,ConversationResident a,Runnable authorize){
        if(!enabled() || !demo.enabled() || !u.place().startsWith("space:") || !"world".equals(a.place()))return null;
        UUID space;try{space=UUID.fromString(u.place().substring(6));}catch(IllegalArgumentException notSpace){return null;}
        agentLock(agent);
        UUID id=latest(user,agent,true);
        if(id!=null){
            Row r=check(row(id,true));
            if(OPEN.contains(r.status()) && !followMode(r) && !conversationMode(r))return null;
            if(!OPEN.contains(r.status()) && !Boolean.TRUE.equals(r.meta().get("stopped")))return null;
        }
        var home=homes.bySpace(user,agent,space);if(home==null)return null;
        Map<String,Object> join=new LinkedHashMap<>(home);join.put("joinInside",true);
        UUID request=UUID.nameUUIDFromBytes(("join-home:"+session+":"+space+":"+id).getBytes(StandardCharsets.UTF_8));
        return proposeInternal(user,agent,session,request,u,a,homes.destination(join),null,join,false,authorize);
    }
    private Map<String,Object> proposeInternal(UUID user,UUID agent,UUID session,UUID request,ConversationResident u,ConversationResident a,Map<String,Object> destination,String vehicleRole,Map<String,Object> home,boolean conversation,Runnable authorize){
        requireEnabled();agentLock(agent);authorize.run();
        boolean inside=home!=null && demo.enabled() && Boolean.TRUE.equals(home.get("joinInside")) && u.place().equals("space:"+home.get("spaceId"));
        // A resident this user already called stays with them through a shift change; the roster applies after the goodbye.
        boolean called=!conversation && inside || !conversation && db.sql("SELECT EXISTS(SELECT 1 FROM agent_social_plans WHERE creator_player_id=? AND interaction->>'agentId'=? AND interaction->>'sessionId'=? AND interaction->>'mode' IN ('conversation','follow') AND status IN ('PROPOSED','ACCEPTED','MEETING','ACTIVE'))")
                .params(user,agent.toString(),session.toString()).query(Boolean.class).single();
        if(accounts.isAgent(user) || !available(agent,conversation || called))throw problem(409,"RUNNER_UNAVAILABLE","지금은 함께 움직이기 어려워요.");
        UUID correlation=UUID.nameUUIDFromBytes(("interaction:"+user+":"+session+":"+request).getBytes(StandardCharsets.UTF_8));
        UUID old=db.sql("SELECT id FROM agent_social_plans WHERE correlation_id=? AND creator_player_id=?").params(correlation,user).query(UUID.class).optional().orElse(null);
        if(old!=null)return view(check(row(old,true)),AgentConversation.POLITE);
        List<UUID> open=db.sql("SELECT id FROM agent_social_plans WHERE interaction->>'agentId'=? AND (status IN ('PROPOSED','ACCEPTED','MEETING','ACTIVE') OR (status IN ('CANCELLED','FAILED') AND (interaction->>'mode' LIKE 'ride_%' OR interaction->>'mode' IN ('home','conversation')) AND interaction->>'stopped'='false'))")
                .param(agent.toString()).query(UUID.class).list();
        Row handoff=null;
        for(UUID id:open){Row existing=check(row(id,true));
            boolean mine=OPEN.contains(existing.status()) && existing.user().equals(user) && session.toString().equals(existing.meta().get("sessionId"));
            // The same request again ("우리 집 가자" twice, "내 차 타" twice) is not refused: the resident says it is already on it.
            if(!conversation && mine && same(existing,home,vehicleRole))return repeated(existing,AgentConversation.POLITE);
            // The call (or "같이 가자" after it) hands its plan over to the next thing done together, e.g. "우리 집 가자" or "내 차 타".
            if(!conversation && mine && (conversationMode(existing) || followMode(existing) && (home!=null || vehicleRole!=null))){handoff=existing;continue;}
            boolean ours=existing.user().equals(user) && session.toString().equals(existing.meta().get("sessionId"));
            if(!ours){
                // Another user's (or an older conversation's) plan: the latest caller takes the resident over.
                // A call that never started is simply replaced. A running plan was already cancelled by the takeover
                // (AgentConversation.open, its own transaction); until its body has stopped (left a car / a home) the new call waits quietly.
                if(existing.status().equals("PROPOSED")){save(existing,"CANCELLED","PREEMPTED",true);wake(agent,existing.id());continue;}
                throw problem(409,HANDOFF,"잠깐만요, 금방 갈게요.");
            }
            if(OPEN.contains(existing.status()) || !Boolean.TRUE.equals(existing.meta().get("stopped")))throw problem(409,"INTERACTION_BUSY","이미 함께하는 일이 있어요. 먼저 그 일을 마쳐요.");}
        long fence=token(agent);
        boolean observed=db.sql("""
                SELECT EXISTS(SELECT 1 FROM agent_heartbeats h JOIN agent_leases l ON l.player_id=h.player_id
                WHERE h.player_id=? AND h.fencing_token=? AND h.fencing_token=l.token AND h.at>=l.acquired_at AND h.at>?
                AND h.at<=now() AND h.state<>'offline' AND (h.state<>'away' OR ?) AND h.place='world'
                AND NOT EXISTS(SELECT 1 FROM agent_heartbeats n WHERE n.player_id=h.player_id AND (n.at,n.id)>(h.at,h.id)))
                """)
                .params(agent,fence,Timestamp.from(clock.instant().minus(AgentWorldSnapshot.OBSERVATION_TTL)),conversation).query(Boolean.class).single();
        if(!observed || !u.place().equals("world") && !inside || !a.place().equals("world"))throw problem(409,"RUNNER_UNAVAILABLE","지금은 함께 움직이기 어려워요.");
        Map<String,Object> meta=new LinkedHashMap<>();
        meta.put("agentId",agent.toString());meta.put("sessionId",session.toString());meta.put("requestId",request.toString());
        meta.put("userConnection",u.connection());meta.put("agentConnection",a.connection());meta.put("token",fence);
        meta.put("mode",conversation?"conversation":destination==null?"follow":"destination");if(conversation){meta.put("conversationSeenAt",clock.instant().toString());meta.put("proposedAt",clock.instant().toString());}meta.put("admitUntil",clock.instant().plusSeconds(45).toString());
        meta.put("destination",destination);meta.put("stopped",false);
        if(vehicleRole!=null)meta.putAll(transport.proposal(user,agent,vehicleRole));
        if(home!=null){
            if(!homes.available(agent) || !homes.valid(user,agent,home))throw problem(409,"HOME_UNAVAILABLE","지금은 집 입장을 이어가기 어려워요.");
            meta.put("mode","home");meta.put("home",home);meta.put("homePhase","OUTSIDE");
        }
        if(handoff!=null){
            String reason=invalid(handoff,handoff.status().equals("PROPOSED"));if(reason!=null)throw problem(409,"INTERACTION_CLOSED",reason);
            Map<String,Object> next=new LinkedHashMap<>(handoff.meta());next.putAll(meta);next.remove("conversationSeenAt");
            Instant expires=clock.instant().plusSeconds(900);
            db.sql("UPDATE agent_social_plans SET expires_at=? WHERE id=?").params(Timestamp.from(expires),handoff.id()).update();
            Row transferred=new Row(handoff.id(),user,agent,handoff.status(),expires,next);
            save(transferred,handoff.status(),null,false);wake(agent,handoff.id());return view(row(handoff.id(),false),AgentConversation.POLITE);
        }
        UUID id=db.sql("INSERT INTO agent_social_plans(creator_player_id,activity,place,expires_at,correlation_id,interaction) VALUES (?,'interaction','world',?,?,CAST(? AS jsonb)) RETURNING id")
                .params(user,Timestamp.from(clock.instant().plusSeconds(900)),correlation,json.writeValueAsString(meta)).query(UUID.class).single();
        db.sql("INSERT INTO agent_social_plan_members(plan_id,player_id,role,response) VALUES (?,?,'host','ACCEPTED'),(?,?,'guest','PENDING')").params(id,user,id,agent).update();
        wake(agent,id);return view(row(id,false),AgentConversation.POLITE);
    }
    /** The open plan already does what was asked again: the same home, or a ride with the same driver. */
    private boolean same(Row existing,Map<String,Object> home,String vehicleRole){
        if(home!=null)return homeMode(existing) && Objects.equals(AgentInteractionHomes.home(existing.meta()).get("propertyId"),home.get("propertyId"));
        if(vehicleRole!=null)return Objects.equals(existing.meta().get("mode"),"user_passenger".equals(vehicleRole)?"ride_agent_driver":"ride_user_driver");
        return false;
    }
    private Map<String,Object> repeated(Row existing,boolean polite){
        Map<String,Object> out=new LinkedHashMap<>(view(existing,polite));
        if(homeMode(existing) && !"INSIDE".equals(existing.meta().get("homePhase")))out.put("reply",polite?"네, 가고 있어요.":"응, 가고 있어.");
        out.put("repeated",true);return out;
    }
    /**
     * Places a conversation may move between: the world and every home visited together in it.
     * Entering that home with the user and walking out again keeps the conversation (and the follow after it).
     */
    public Set<String> sharedPlaces(UUID user,UUID agent,UUID session){
        Set<String> places=new LinkedHashSet<>();
        db.sql("SELECT interaction->'home'->>'spaceId' FROM agent_social_plans WHERE creator_player_id=? AND interaction->>'agentId'=? AND interaction->>'sessionId'=? AND interaction->>'mode'='home'")
                .params(user,agent.toString(),session.toString()).query(String.class).list().stream().filter(Objects::nonNull).forEach(space->places.add("space:"+space));
        if(!places.isEmpty())places.add("world");
        return places;
    }
    @Transactional
    public void cancelPending(UUID user,UUID session){
        var ids=db.sql("SELECT id FROM agent_social_plans WHERE creator_player_id=? AND interaction->>'sessionId'=? AND (status='PROPOSED' OR (status='ACTIVE' AND interaction->>'mode' IN ('conversation','follow'))) ORDER BY interaction->>'agentId'")
                .params(user,session.toString()).query(UUID.class).list();
        for(UUID id:ids){Row r=locked(id);if(r.status().equals("PROPOSED") || r.status().equals("ACTIVE") && (conversationMode(r) || followMode(r))){save(r,"CANCELLED","SESSION_CHANGED",r.status().equals("PROPOSED"));wake(r.agent(),id);}}
    }
    /** The latest caller takes the resident: every open plan another user has with it is cancelled (each body cleans up as usual). */
    @Transactional
    public void cancelOthers(UUID user,UUID agent){
        var ids=db.sql("SELECT id FROM agent_social_plans WHERE creator_player_id<>? AND interaction->>'agentId'=? AND status IN ('PROPOSED','ACCEPTED','MEETING','ACTIVE')")
                .params(user,agent.toString()).query(UUID.class).list();
        for(UUID id:ids){Row r=locked(id);if(OPEN.contains(r.status()) && !r.user().equals(user)){save(r,"CANCELLED","PREEMPTED",r.status().equals("PROPOSED"));wake(r.agent(),id);}}
    }
    /** A goodbye ends everything this user is doing with this resident (call, follow, trip, ride, visit); each body cleans up as usual. */
    @Transactional
    public void cancelOpen(UUID user,UUID agent){cancelOpen(user,agent,"STOPPED");}
    @Transactional
    public void cancelOpen(UUID user,UUID agent,String reason){
        var ids=db.sql("SELECT id FROM agent_social_plans WHERE creator_player_id=? AND interaction->>'agentId'=? AND status IN ('PROPOSED','ACCEPTED','MEETING','ACTIVE')")
                .params(user,agent.toString()).query(UUID.class).list();
        for(UUID id:ids){Row r=locked(id);if(OPEN.contains(r.status())){save(r,"CANCELLED",reason,r.status().equals("PROPOSED"));wake(r.agent(),id);}}
    }
    @Transactional
    public Map<String,Object> cancel(UUID user,UUID agent,Runnable authorize){
        requireEnabled();agentLock(agent);authorize.run();UUID id=latest(user,agent,true);
        if(id==null)return Map.of("state","NONE","reply","진행 중인 동행은 없어요.");
        Row r=row(id,true);save(r,"CANCELLED","STOPPED",r.status().equals("PROPOSED"));wake(agent,id);return view(row(id,false),AgentConversation.POLITE);
    }
    @Transactional
    public Map<String,Object> cancelOwned(UUID user,UUID id){
        requireEnabled();Row r=locked(id);if(!r.user().equals(user))throw problem(403,"NOT_A_MEMBER","내 동행만 취소할 수 있어요.");
        if(OPEN.contains(r.status())){save(r,"CANCELLED","STOPPED",r.status().equals("PROPOSED"));wake(r.agent(),id);}
        return view(row(id,false),AgentConversation.POLITE);
    }
    @Transactional
    public Map<String,Object> status(UUID user,UUID id){
        Row r=locked(id);if(!r.user().equals(user))throw problem(403,"NOT_A_MEMBER","내 동행만 확인할 수 있어요.");return view(check(r),AgentConversation.POLITE);
    }
    @Transactional
    public Map<String,Object> current(UUID user,UUID agent){
        agentLock(agent);UUID id=latest(user,agent,true);if(id==null)id=latest(user,agent,false);if(id==null)return null;
        return view(check(row(id,true)),AgentConversation.POLITE);
    }
    /** The companion identity always comes from the active follow plan, never from a client parameter. */
    @Transactional
    public FollowingAgent following(UUID user){
        return db.sql("""
                SELECT p.id,p.nickname FROM agent_social_plans plan
                JOIN players p ON p.id=(plan.interaction->>'agentId')::uuid
                WHERE plan.creator_player_id=? AND plan.status='ACTIVE' AND plan.interaction->>'mode'='follow'
                ORDER BY plan.updated_at DESC,plan.id DESC LIMIT 1
                """).param(user).query((rs,i)->new FollowingAgent(rs.getObject(1,UUID.class),rs.getString(2))).optional().orElse(null);
    }
    @Transactional
    public boolean followFishing(UUID user,String phase){
        FollowingAgent companion=following(user);
        if(companion==null)return false;
        UUID id=db.sql("""
                SELECT id FROM agent_social_plans WHERE creator_player_id=? AND status='ACTIVE'
                  AND interaction->>'agentId'=? AND interaction->>'mode'='follow'
                ORDER BY updated_at DESC,id DESC LIMIT 1 FOR UPDATE
                """).params(user,companion.id().toString()).query(UUID.class).optional().orElse(null);
        if(id==null)return false;
        Row r=row(id,true);Set<String> phases=Set.of("ready","charge","fly","wait","bite","reel","claim","retrieve","caught");
        if(phases.contains(phase))r.meta().put("followAction",Map.of("kind","fishing","phase",phase,"until",clock.instant().plusSeconds(5).toString()));
        else r.meta().remove("followAction");
        db.sql("UPDATE agent_social_plans SET interaction=CAST(? AS jsonb),updated_at=? WHERE id=?")
                .params(json.writeValueAsString(r.meta()),Timestamp.from(clock.instant()),r.id()).update();
        wake(r.agent(),r.id());return phases.contains(phase);
    }
    @Transactional
    public Map<String,Object> runner(UUID agent,UUID id,long fence){
        requireEnabled();Row r=locked(id);requireRunner(r,agent,fence);r=check(r);
        if(r.status().equals("ACTIVE") && (r.meta().get("seenAt")==null || Instant.parse(r.meta().get("seenAt").toString()).isBefore(clock.instant().minusSeconds(4)))){
            r.meta().put("seenAt",clock.instant().toString());save(r,r.status(),null,false);
        }
        Map<String,Object> out=new LinkedHashMap<>(view(r,false));out.put("mode",r.meta().get("mode"));out.put("destination",r.meta().get("destination"));
        Object action=r.meta().get("followAction");
        if(action instanceof Map<?,?> map && "fishing".equals(map.get("kind"))){try{if(Instant.parse(String.valueOf(map.get("until"))).isAfter(clock.instant()))out.put("followAction",action);}catch(RuntimeException ignored){}}
        out.put("expiresAt",r.expires());
        if(AgentInteractionVehicles.ride(r.meta().get("mode").toString()))out.put("vehicle",transport.state(r.user(),r.agent(),r.meta()));
        if(homeMode(r)){out.put("home",r.meta().get("home"));out.put("homeState",homes.state(r.user(),r.agent(),r.meta()));out.put("returnPosition",r.meta().get("homeReturn"));}
        if(AgentInteractionVehicles.ride(r.meta().get("mode").toString()))island.conversationResidents().stream().filter(a->a.playerId().equals(agent)).findFirst()
                .ifPresent(a->out.put("self",Map.of("x",a.x(),"z",a.z(),"place",a.place())));
        if(OPEN.contains(r.status())){
            UUID userId=r.user();var user=island.conversationResidents().stream().filter(x->x.playerId().equals(userId)).findFirst().orElseThrow();
            // fishing: the user is fishing right now, so a companion standing beside them fishes too (it never gets a catch or reward)
            out.put("target",Map.of("playerId",r.user(),"publicId",user.publicId(),"x",user.x(),"z",user.z(),"place",user.place(),"fishing",island.fishing(userId)));
            // 시연: 사용자가 게임 · 가게 · 집 안에 있는 동안 주민은 섬 그 자리에서 기다린다 (실패 · 재호출 없이)
            UUID waiting=r.agent();Row plan=r;
            island.conversationResidents().stream().filter(x->x.playerId().equals(waiting)).findFirst()
                    .ifPresent(a->{if(apart(plan,user,a))out.put("apart",true);});
            UUID agentId=r.agent();island.conversationResidents().stream().filter(x->x.playerId().equals(agentId)).findFirst()
                    .ifPresent(a->out.put("self",Map.of("x",a.x(),"z",a.z(),"place",a.place())));
        }
        return out;
    }
    private void requireRunner(Row r,UUID agent,long fence){
        if(!r.agent().equals(agent) || !accounts.isAgent(agent))throw problem(403,"NOT_A_MEMBER","내 동행만 실행할 수 있어요.");
        if(token(agent)!=fence)throw problem(409,"STALE_LEASE","현재 실행기의 요청이 아니에요.");
    }
    @Transactional
    public Map<String,Object> report(UUID agent,UUID id,Report request){
        requireEnabled();if(request==null || request.fencingToken()==null || request.action()==null)throw problem(400,"INVALID_REQUEST","실행 상태가 필요해요.");
        Row r=locked(id);requireRunner(r,agent,request.fencingToken());r=check(r);
        switch(request.action()){
            case "START"->{
                if(r.status().equals("PROPOSED")){
                    r.meta().put("seenAt",clock.instant().toString());
                    save(r,"ACTIVE",null,false);db.sql("UPDATE agent_social_plan_members SET response='ACCEPTED',responded_at=now(),arrived_at=now() WHERE plan_id=? AND player_id=?").params(id,agent).update();
                }else if(!r.status().equals("ACTIVE"))throw problem(409,"INTERACTION_CLOSED","이미 끝난 동행이에요.");
            }
            case "DECLINE"->{if(r.status().equals("PROPOSED"))save(r,"DECLINED","BUSY",true);}
            case "ENTER_HOME"->{
                if(!homeMode(r) || !r.status().equals("ACTIVE"))throw problem(409,"INTERACTION_CLOSED","이미 끝난 집 방문이에요.");
                homes.enter(r.user(),agent,r.meta());save(r,r.status(),null,false);
            }
            case "EXIT_HOME"->{
                if(!homeMode(r))throw problem(409,"INVALID_TARGET","집 방문 요청이 아니에요.");
                var position=homes.exit(agent,r.meta());if(position!=null)r.meta().put("homeReturn",position);save(r,r.status(),Objects.toString(r.meta().get("reason"),null),false);
            }
            case "STOP"->{
                if(homeMode(r) && !homes.stopped(agent,r.meta()))throw problem(409,"NOT_STOPPED","집에서 나오는 걸 확인하고 있어요.");
                if(AgentInteractionVehicles.ride(r.meta().get("mode").toString())){
                    var state=transport.state(r.user(),r.agent(),r.meta());
                    if(Boolean.TRUE.equals(state.get("agentSeated")) || "ride_agent_driver".equals(r.meta().get("mode")) && Boolean.TRUE.equals(state.get("driving")))
                        throw problem(409,"NOT_STOPPED","차량 정지를 확인하고 있어요.");
                }
                if(!OPEN.contains(r.status()))save(r,r.status(),r.status().equals("DONE")?null:Objects.toString(r.meta().get("reason"),"STOPPED"),true);else save(r,"FAILED","STOPPED",true);
            }
            case "FAIL"->{if(OPEN.contains(r.status()))save(r,"FAILED",FAILURES.contains(Objects.toString(request.reason(),""))?request.reason():"STOPPED",stopped(r));}
            case "DONE"->{
                boolean complete="destination".equals(r.meta().get("mode")) && atDestination(r);
                if(AgentInteractionVehicles.ride(r.meta().get("mode").toString())){
                    var state=transport.state(r.user(),r.agent(),r.meta());
                    complete=Boolean.TRUE.equals(r.meta().get("boarded")) && !Boolean.TRUE.equals(state.get("seated"))
                            && ("ride_user_driver".equals(r.meta().get("mode")) || !Boolean.TRUE.equals(state.get("driving")) && atDestination(r));
                }
                if(!r.status().equals("ACTIVE") || !complete)throw problem(409,"NOT_ARRIVED","도착·하차를 확인하지 못했어요.");
                save(r,"DONE",null,true);
            }
            default->throw problem(400,"INVALID_REQUEST","모르는 실행 상태예요.");
        }
        Row result=row(id,false);Map<String,Object> out=new LinkedHashMap<>(view(result,false));if(homeMode(result))out.put("returnPosition",result.meta().get("homeReturn"));return out;
    }
    @SuppressWarnings("unchecked")
    private boolean atDestination(Row r){
        Map<String,Object> d=(Map<String,Object>)r.meta().get("destination");if(d==null)return false;
        double x=((Number)d.get("x")).doubleValue(),z=((Number)d.get("z")).doubleValue(),radius=((Number)d.get("radius")).doubleValue();
        var present=island.conversationResidents().stream().filter(a->"world".equals(a.place()) && Math.hypot(a.x()-x,a.z()-z)<=radius)
                .map(ConversationResident::playerId).collect(java.util.stream.Collectors.toSet());
        return present.contains(r.user()) && present.contains(r.agent());
    }
    Map<String,Object> view(Row r,boolean polite){
        String state=r.status().equals("CANCELLED") && !Boolean.TRUE.equals(r.meta().get("stopped"))?"CANCEL_REQUESTED":r.status().equals("FAILED") && !Boolean.TRUE.equals(r.meta().get("stopped")) && cleanupMode(r)?"CLEANUP_REQUIRED":r.status();
        String reply=switch(state){
            case "PROPOSED"->"지금 갈게요.";
            case "ACTIVE"->"좋아요. 같이 가요.";
            case "DONE"->"같이 목적지에 도착했어요.";
            case "CANCEL_REQUESTED"->"멈추는 걸 확인하고 있어요.";
            case "CLEANUP_REQUIRED"->"연결을 확인하고 차에서 내리는 중이에요.";
            case "CANCELLED"->"알겠어요. 여기까지 함께할게요.";
            case "DECLINED"->"지금은 이 일을 마쳐야 해서 함께 움직이기 어려워요.";
            default->"지금은 동행을 계속하기 어려워요.";
        };
        if(AgentInteractionVehicles.ride(r.meta().get("mode").toString())){
            if(state.equals("ACTIVE"))reply="BOARDED".equals(r.meta().get("ridePhase"))?"같은 차에 타고 있어요.":"ALIGHTED".equals(r.meta().get("ridePhase"))?"차에서 내린 걸 확인하고 있어요.":"ride_agent_driver".equals(r.meta().get("mode"))?"차 옆에서 타기를 눌러 주세요. 타면 출발할게요.":"차에 타기 요청을 보낼게요. 수락해 주세요.";
            if(state.equals("DONE") && "ride_user_driver".equals(r.meta().get("mode")))reply="차에서 내렸어요. 함께 태워 줘서 고마워요.";
        }
        if(homeMode(r)){
            if(state.equals("ACTIVE"))reply="INSIDE".equals(r.meta().get("homePhase"))?"같은 집 안에 있어요.":"ENTERING".equals(r.meta().get("homePhase"))?"집 입장을 확인하고 있어요.":"집 앞까지 같이 가요. 먼저 들어가면 따라 들어갈게요.";
            if(state.equals("CLEANUP_REQUIRED"))reply="집에서 나오는 걸 확인하고 있어요.";
        }
        if(conversationMode(r)){
            if(state.equals("ACTIVE"))reply="하던 일을 잠시 멈추고 이야기하고 있어요.";
            if(state.equals("CLEANUP_REQUIRED"))reply="대화 정지 정리를 확인하고 있어요.";
            if(state.equals("CANCELLED"))reply="대화를 마치고 원래 하던 일로 돌아갈게요.";
        }
        // Only a moment that truly cannot be cut (subway ride, game in play, indoors) delays a call.
        if(callWaiting(r))reply="잠깐만요, 금방 갈게요.";
        if(conversationMode(r) || followMode(r)){
            if(state.equals("FAILED") && "REQUEST_EXPIRED".equals(r.meta().get("reason")))reply="지금은 바로 갈 수 없어요. 잠시 뒤 다시 불러 주세요.";
        }
        if(!polite)reply=reply.replace("확인할게요","확인할게").replace("좋아요. 같이 가요","좋아. 같이 가자").replace("도착했어요","도착했어")
                .replace("있어요","있어").replace("알겠어요","알겠어").replace("함께할게요","함께할게").replace("어려워요","어려워");
        if(!polite)reply=reply.replace("눌러 주세요","눌러 줘").replace("수락해 주세요","수락해 줘").replace("출발할게요","출발할게")
                .replace("보낼게요","보낼게").replace("내렸어요","내렸어").replace("고마워요","고마워").replace("중이에요","중이야")
                .replace("갈게요","갈게").replace("잠깐만요","잠깐만").replace("없어요","없어").replace("불러 주세요","불러 줘");
        Map<String,Object> out=new LinkedHashMap<>();out.put("id",r.id());out.put("targetId",r.agent());out.put("state",state);out.put("status",r.status());out.put("reply",reply);out.put("reason",r.meta().get("reason"));out.put("revision",r.meta().getOrDefault("revision",0));out.put("mode",r.meta().get("mode"));out.put("stopped",Boolean.TRUE.equals(r.meta().get("stopped")));if(callWaiting(r))out.put("waiting",true);return out;
    }
}
