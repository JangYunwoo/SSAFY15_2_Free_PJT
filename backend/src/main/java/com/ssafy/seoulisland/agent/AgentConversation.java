package com.ssafy.seoulisland.agent;

import java.util.*;
import java.util.concurrent.Semaphore;
import org.springframework.stereotype.Service;
import org.springframework.jdbc.core.simple.JdbcClient;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.island.Island.ConversationResident;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.property.PropertyVisits;
import tools.jackson.databind.json.JsonMapper;

/** Ephemeral explicitly addressed public conversation. It cannot execute game actions. */
@Service
public class AgentConversation {
    static final double RANGE = 12;
    static final long TTL = 10 * 60_000;
    private final Island island;
    private final AgentAccounts accounts;
    private final AgentChatTurns turns;
    private final PropertyVisits visits;
    private final AgentConversationModel model;
    private final JdbcClient db;
    private final JsonMapper json;
    private final AgentConversationKnowledge knowledge;
    private final AgentInteractions interactions;
    private final Map<UUID,Session> sessions = new LinkedHashMap<>();
    private final Map<UUID,Long> lastTurn = new HashMap<>();
    private final Semaphore modelSlot = new Semaphore(1,true);
    private volatile long modelBackoffUntil;
    private static final org.slf4j.Logger log=org.slf4j.LoggerFactory.getLogger(AgentConversation.class);
    static final class Session {
        UUID id=UUID.randomUUID();
        UUID agent;
        String userConnection, agentConnection, place;
        long touched=System.currentTimeMillis();
        int variant;
        boolean busy;
        boolean destinationQuestion,confirmFollow;
        boolean vehicleRoleQuestion;
        String vehicleRole;
        boolean homeQuestion;
        UUID homeOwner;
        long questionAt;
        List<String> recent=new ArrayList<>();
        LinkedHashMap<UUID,Map<String,Object>> replies=new LinkedHashMap<>();
        Set<UUID> processed=new HashSet<>();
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
    private List<ConversationResident> agents(List<ConversationResident> all) {
        Set<UUID> ids=accounts.agentIdsAmong(all.stream().map(ConversationResident::playerId).toList());
        return all.stream().filter(r -> ids.contains(r.playerId())).toList();
    }
    private ConversationResident user(UUID id,List<ConversationResident> all) {
        return all.stream().filter(r -> r.playerId().equals(id)).findFirst().orElseThrow(() -> fail(409,"NOT_ON_ISLAND","섬 연결을 다시 확인해 주세요."));
    }
    private boolean near(ConversationResident u,ConversationResident a) {
        return !u.playerId().equals(a.playerId()) && u.place().equals(a.place()) && (u.place().equals("world") || u.place().startsWith("space:"))
                && Math.hypot(u.x()-a.x(),u.z()-a.z())<=RANGE;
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
    public Map<String,Object> open(UUID me,Open request) {
        if (request==null) throw fail(400,"INVALID_REQUEST","대상을 선택해 주세요.");
        var pair=validate(me,request.targetId());
        Session previous;Map<String,Object> result;
        synchronized(this) {
            expire();
            if (!sessions.containsKey(me) && sessions.size()>=1024) throw fail(429,"CHAT_BUSY","잠시 뒤 다시 말해 주세요.");
            Session s=new Session();s.agent=pair[1].playerId();s.userConnection=pair[0].connection();s.agentConnection=pair[1].connection();s.place=pair[0].place();previous=sessions.put(me,s);
            result=Map.of("sessionId",s.id,"playerId",s.agent,"publicId",pair[1].publicId(),"name",pair[1].name(),"visibility","nearby-public");
        }
        if(previous!=null && interactions.enabled())interactions.cancelPending(me,previous.id);
        if(interactions.enabled()){
            var active=interactions.current(me,request.targetId());
            result=new LinkedHashMap<>(result);
            if(active!=null)result.put("interaction",active);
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
        current(me,s,validate(me,s.agent));
        if(interactions.enabled())interactions.touchConversation(me,s.agent,s.id,()->current(me,s,validate(me,s.agent)));
        Map<String,Object> result=new LinkedHashMap<>();result.put("sessionId",s.id);
        if(interactions.enabled()){
            var action=interactions.current(me,s.agent);
            if(action!=null)result.put("interaction",action);
            else try {
                var pair=validate(me,s.agent);
                result.put("interaction",interactions.pause(me,s.agent,s.id,pair[0],pair[1],()->current(me,s,validate(me,s.agent))));
            } catch(ApiProblem unavailable){result.put("pauseError",unavailable.getMessage());}
        }
        return result;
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
        if(request==null || request.sessionId()==null || request.requestId()==null || request.text()==null || request.text().isBlank() || request.text().length()>300)
            throw fail(400,"INVALID_REQUEST","말은 1~300자로 입력해 주세요.");
        String text=Island.cleanConversationText(request.text());
        Session s;
        synchronized(this) { s=sessions.get(me); }
        if(s==null || !s.id.equals(request.sessionId())) throw fail(409,"SESSION_EXPIRED","대화 상대를 다시 선택해 주세요.");
        current(me,s,validate(me,s.agent));
        synchronized(this) {
            expire();
            if(sessions.get(me)!=s) throw fail(409,"SESSION_EXPIRED","대화 상대를 다시 선택해 주세요.");
            var cached=s.replies.get(request.requestId());
            if(cached!=null) {
                if(!cached.get("text").equals(text)) throw fail(409,"REQUEST_MISMATCH","이미 보낸 요청이에요.");
                return cached;
            }
            if(s.processed.contains(request.requestId()))throw fail(409,"REQUEST_EXPIRED","지난 요청은 다시 실행할 수 없어요. 새로 입력해 주세요.");
            if(s.processed.size()>=512)throw fail(409,"SESSION_EXPIRED","대화 상대를 다시 선택해 주세요.");
            if(s.busy || System.currentTimeMillis()-lastTurn.getOrDefault(me,0L)<700) throw fail(429,"CHAT_BUSY","답을 듣고 다시 말해 주세요.");
            s.busy=true;s.touched=System.currentTimeMillis();lastTurn.put(me,s.touched);
        }
        long started=System.currentTimeMillis();String by="prepared";
        try {
            var pair=validate(me,s.agent);current(me,s,pair);
            String body=text.replaceFirst("^\\s*@?"+java.util.regex.Pattern.quote(pair[1].name())+"(?:아|야|님)?(?=$|[\\s,!?~.:])","").strip();
            var meaning=AgentConversationIntent.of(body);boolean polite=!turns.relation(s.agent,me,false).tone().equals("casual");
            boolean grounded=knowledge.supports(body);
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
            boolean command=commandsEnabled && (meaning.intent().equals("DESTINATION")
                    || meaning.intent().equals("FOLLOW") && (confirmed || AgentConversationIntent.explicitFollow(body))
                    || meaning.intent().equals("VEHICLE") && (answeredRole!=null || vehicleFollowup || AgentConversationIntent.explicitVehicle(body))
                    || meaning.intent().equals("CANCEL") && AgentConversationIntent.physicalCancel(body));
            Map<String,Object> interaction=null;
            String trust="none",source="prepared";
            String reply;
            if(grounded || command)reply="";
            else if(commandsEnabled && meaning.intent().equals("FOLLOW")){
                synchronized(this){current(me,s,pair);s.confirmFollow=true;s.questionAt=System.currentTimeMillis();}
                reply=polite?"같이 가자는 뜻인가요?":"같이 가자는 뜻이야?";
                meaning=new AgentConversationIntent.Meaning("CLARIFY","companion","follow","NEEDS_CONFIRMATION");
            }
            else if(commandsEnabled && meaning.intent().equals("VEHICLE")){
                synchronized(this){current(me,s,pair);s.vehicleRoleQuestion=true;s.questionAt=System.currentTimeMillis();}
                reply=polite?"누가 운전할까요?":"누가 운전할까?";
                meaning=new AgentConversationIntent.Meaning("CLARIFY","none","ride","NEEDS_CONFIRMATION");
            }
            else if(body.isBlank() || !meaning.intent().equals("CHAT")) reply=AgentConversationIntent.prepared(meaning,polite,s.variant++);
            else {
                if(System.currentTimeMillis()<modelBackoffUntil || !modelSlot.tryAcquire()) throw fail(503,"MODEL_BUSY","잠시 뒤 다시 얘기해 주세요.");
                AgentConversationModel.Answer answer;
                try { answer=model.answer(body,persona(s.agent),List.copyOf(s.recent),polite); }
                finally { modelSlot.release(); }
                if(answer.code()!=null) { modelBackoffUntil=System.currentTimeMillis()+5000;throw fail(503,answer.code(),"답이 늦어지고 있어요. 잠시 뒤 다시 말해 주세요."); }
                if(!List.of("CHAT","GREETING","CLARIFY").contains(answer.intent())) {
                    meaning=new AgentConversationIntent.Meaning(answer.intent(),"none","none","UNAVAILABLE");reply=AgentConversationIntent.prepared(meaning,polite,s.variant++);by="model-classified-prepared";
                } else {
                    meaning=new AgentConversationIntent.Meaning(answer.intent(),"none","none",answer.intent().equals("CLARIFY")?"NEEDS_CONFIRMATION":"UNDERSTOOD");
                    reply=answer.reply();by="model-selected-prepared";
                }
                if(reply==null || reply.isBlank()) throw fail(503,"INVALID_OUTPUT","잠시 뒤 다시 얘기해 주세요.");
                if(commandsEnabled && meaning.intent().equals("FOLLOW")){
                    synchronized(this){current(me,s,pair);s.confirmFollow=true;s.questionAt=System.currentTimeMillis();}
                    reply=polite?"같이 가자는 뜻인가요?":"같이 가자는 뜻이야?";
                    meaning=new AgentConversationIntent.Meaning("CLARIFY","companion","follow","NEEDS_CONFIRMATION");
                }
            }
            reply=Island.cleanConversationText(reply);
            pair=validate(me,s.agent);current(me,s,pair);
            if(command){
                synchronized(this){current(me,s,pair);s.processed.add(request.requestId());s.confirmFollow=false;}
                if(meaning.intent().equals("CANCEL"))interaction=interactions.cancel(me,s.agent,()->current(me,s,validate(me,s.agent)));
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
                    }else interaction=interactions.proposeVehicle(me,s.agent,s.id,request.requestId(),pair[0],pair[1],destination,role,()->current(me,s,validate(me,s.agent)));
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
            synchronized(this) {
                current(me,s,pair);
                if(grounded){
                    if(Set.of("MEMORY_WRITE","MEMORY_FORGET","MEMORY_CORRECT").contains(meaning.intent())){
                        s.recent.clear();s.replies.entrySet().removeIf(e->"grounded-prepared".equals(e.getValue().get("by")));
                    }
                }
                if(!island.conversationExchange(pair[0],pair[1],request.requestId(),text,reply))throw fail(409,"SESSION_EXPIRED","대화 상대를 다시 선택해 주세요.");
                if(!grounded && !command){s.recent.add("상대: "+body);s.recent.add("나: "+reply);while(s.recent.size()>8)s.recent.removeFirst();}
                Map<String,Object> result=new LinkedHashMap<>(Map.ofEntries(Map.entry("contract","agent-conversation-v1"),Map.entry("sessionId",s.id),Map.entry("requestId",request.requestId()),Map.entry("targetId",s.agent),Map.entry("text",text),Map.entry("reply",reply),Map.entry("intent",meaning.intent()),Map.entry("role",meaning.role()),Map.entry("activity",meaning.activity()),Map.entry("state",meaning.state()),Map.entry("by",by),Map.entry("trust",trust),Map.entry("source",source),Map.entry("latencyMs",System.currentTimeMillis()-started)));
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
        } finally { synchronized(this){s.busy=false;} }
    }
    private String persona(UUID id) {
        String raw=db.sql("SELECT c.card::text FROM agent_cards c JOIN auth_identities ai ON ai.provider='LOCAL' AND ai.provider_subject=c.login_id JOIN players p ON p.account_id=ai.account_id WHERE p.id=? AND c.enabled")
                .param(id).query(String.class).optional().orElse("{}");
        var node=json.readTree(raw);return node.path("summary").asString("")+" / "+node.path("speech").asString("");
    }
}
