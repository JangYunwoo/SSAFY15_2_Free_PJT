package com.ssafy.seoulisland.agent;

import java.net.URI;
import java.net.http.*;
import java.nio.file.*;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import com.ssafy.seoulisland.support.*;
import com.ssafy.seoulisland.island.Island;
import tools.jackson.databind.json.JsonMapper;

/** Opt-in owned local QA fixture. Real server, auth, WebSockets and plan-worker/Ollama path. */
@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.DEFINED_PORT, properties={
        "server.port=18145","app.npc.enabled=false","app.npc.mode=direct","app.agents.conversation.relay-enabled=true","app.agents.conversation.interactions-enabled=true",
        "app.cors.allowed-origins=http://127.0.0.1:5179,http://localhost:5179","app.worker.autostart=false","app.npc.relay-autostart=false",
        "app.worker.credentials=conversation-fixture:local-fixture-not-production-secret"})
@ActiveProfiles({"test","local"})
@ContextConfiguration(initializers={PostgresInitializer.class,S3MockInitializer.class})
@EnabledIfEnvironmentVariable(named="CONVERSATION_PLAYGROUND",matches="1")
class AgentConversationPlaygroundTest {
    @Autowired JdbcTemplate jdbc;
    @Autowired Island island;
    @org.springframework.test.context.bean.override.mockito.MockitoSpyBean AgentAccounts accounts;
    @org.springframework.test.context.bean.override.mockito.MockitoSpyBean AgentStoryPlan storyPlan;
    @Value("${local.server.port}") int port;
    final JsonMapper json=JsonMapper.builder().build();
    final HttpClient http=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();
    final List<WebSocket> sockets=new ArrayList<>();
    volatile boolean running=true;
    volatile Path qaDir;
    final Map<String,String> workerHeaders=Map.of("X-Worker-Id","conversation-fixture","X-Worker-Secret","local-fixture-not-production-secret","X-Relay-Id","conversation-local-fixture");
    Map<String,Object> account(String login,String name) {
        ApiClient api=new ApiClient(port);
        api.send("POST","/api/v1/auth/signup",Map.of("loginId",login,"password","testpassword1","nickname",name),null);
        String cookie=api.send("POST","/api/v1/auth/login",Map.of("loginId",login,"password","testpassword1"),null).cookie();
        var player=api.send("GET","/api/v1/me",null,cookie).child("player");
        return Map.of("login",login,"name",name,"id",player.get("id"),"cookie",cookie);
    }
    WebSocket resident(Map<String,Object> user,double x,double z) {
        var socket=http.newWebSocketBuilder().header("Cookie",user.get("cookie").toString()).buildAsync(URI.create("ws://127.0.0.1:"+port+"/ws/island"),new WebSocket.Listener(){
            public void onOpen(WebSocket ws){ws.request(1);}
            public CompletionStage<?> onText(WebSocket ws,CharSequence data,boolean last){ws.request(1);return null;}
            public CompletionStage<?> onBinary(WebSocket ws,java.nio.ByteBuffer data,boolean last){ws.request(1);return null;}
        }).join();
        socket.sendText(json.writeValueAsString(Map.of("t","hello","look",Map.of(),"pl","world","x",x,"z",z)),true).join();sockets.add(socket);return socket;
    }
    void worker() {
        ApiClient api=new ApiClient(port);
        while(running) try {
            var job=api.sendWithHeaders("POST","/api/internal/v1/npc-llm/claim",Map.of("kinds",List.of("plan")),workerHeaders);
            if(job.status()!=200)continue;
            Map<String,Object> payload=new LinkedHashMap<>();
            for(String key:List.of("model","messages","format","options","keep_alive"))if(job.body().containsKey(key))payload.put(key,job.body().get(key));
            payload.put("think",false);payload.put("stream",false);
            payload.put("keep_alive",job.body().getOrDefault("keepAlive","10m"));
            String loaded="unknown";
            try{
                var ps=http.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:11434/api/ps")).timeout(Duration.ofSeconds(3)).GET().build(),HttpResponse.BodyHandlers.ofString());
                loaded="no";for(var item:json.readTree(ps.body()).path("models"))if("qwen3:8b".equals(item.path("name").asString()))loaded="yes";
            }catch(Exception ignored){}
            long start=System.nanoTime();
            var response=http.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:11434/api/chat")).timeout(Duration.ofSeconds(30)).header("Content-Type","application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(payload))).build(),HttpResponse.BodyHandlers.ofString());
            String content=json.readTree(response.body()).path("message").path("content").asString();
            var metrics=json.readTree(response.body());
            Files.writeString(qaDir.resolve("model-metrics.jsonl"),json.writeValueAsString(Map.of("httpMs",(System.nanoTime()-start)/1_000_000,
                    "loadMs",metrics.path("load_duration").asLong(0)/1_000_000,"totalMs",metrics.path("total_duration").asLong(0)/1_000_000,"wasLoadedBefore",loaded,"at",System.currentTimeMillis()))+"\n",StandardOpenOption.CREATE,StandardOpenOption.APPEND);
            api.sendWithHeaders("POST","/api/internal/v1/npc-llm/"+job.body().get("jobId")+"/complete",Map.of("content",content),workerHeaders);
        } catch(Exception error) {if(running)System.out.println("CONVERSATION_FIXTURE_WORKER "+error.getClass().getSimpleName());}
    }
    @Test @org.junit.jupiter.api.Timeout(value=40,unit=TimeUnit.MINUTES)
    void ownedBrowserFixture() throws Exception {
        Path dir=Path.of(System.getenv("CONVERSATION_QA_DIR"));Files.createDirectories(dir);qaDir=dir;
        var u=account("convfixtureuser","대화검증자");var v=account("convfixtureuser2","대화검증둘");
        var a=account("convfixturea","다온");var b=account("convfixtureb","누리");
        // Connect as normal members, then use the supported live card registration path.
        resident(a,0,0);resident(b,2,0);Thread.sleep(1000);
        Path cards=dir.resolve("cards");Files.createDirectories(cards);
        for(var user:List.of(a,b)){
            String card=json.writeValueAsString(Map.of("loginId",user.get("login"),"nickname",user.get("name"),"gender","m",
                    "look",Map.of("skin","#e7ab7c","hair","#452e2c","shirt","#aaccdd","pants","#334466"),"spot","1".equals(System.getenv("CONVERSATION_QA_HOME"))?Map.of("x",124.5,"z",124):Map.of("x",user==a?0:2,"z",0),
                    "summary",user==a?"차분함":"밝고 친근함","speech",user==a?"짧고 깔끔한 말투":"친근하고 따뜻한 말투","likes",List.of("fishing")));
            jdbc.update("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?,?,CAST(? AS jsonb))",user.get("login"),user.get("name"),card);
            Files.writeString(cards.resolve(user.get("login")+".json"),card);
        }
        if("1".equals(System.getenv("CONVERSATION_QA_HOME"))){
            // Owned disposable fixture: a pre-owned real residential unit and a catch, never a gameplay purchase/catch claim.
            UUID parcel=jdbc.queryForObject("SELECT id FROM property_parcels WHERE parcel_code='SONGPA-APT1-301'",UUID.class),asset=UUID.randomUUID(),space=UUID.randomUUID();
            jdbc.update("INSERT INTO owned_assets(id,asset_type,owner_player_id,lifecycle_status) VALUES (?,'PROPERTY',?::uuid,'ACTIVE')",asset,u.get("id").toString());
            jdbc.update("INSERT INTO property_instances(owned_asset_id,parcel_id,property_type,purchase_price) SELECT ?,id,property_type,base_price FROM property_parcels WHERE id=?",asset,parcel);
            jdbc.update("INSERT INTO space_instances(id,property_asset_id) VALUES (?,?)",space,asset);
            jdbc.update("INSERT INTO sea_fish_catches(player_id,species_code,length_cm,status,caught_at) VALUES (?::uuid,(SELECT code FROM fish_species WHERE code='SEA_BASS' UNION ALL SELECT code FROM fish_species WHERE code<>'SEA_BASS' ORDER BY code LIMIT 1),27,'OWNED',now())",a.get("id").toString());
            Files.writeString(dir.resolve("home.json"),json.writeValueAsString(Map.of("asset",asset,"space",space,"parcel",parcel,"owner",u.get("id"))));
        }
        if("1".equals(System.getenv("CONVERSATION_QA_TRANSPORT"))){
            // Owned disposable fixture only: pre-existing cars/licenses/friendship, not gameplay acquisition.
            for(var owner:List.of(a,u)){
                UUID player=UUID.fromString(owner.get("id").toString()),op=UUID.randomUUID(),car=UUID.randomUUID();
                jdbc.update("INSERT INTO business_operations(id,actor_player_id,operation_type,idempotency_key,request_hash,status) VALUES (?,?,'SEED',?,?,'COMMITTED')",op,player,"seed-"+op,"0".repeat(64));
                String mesh="""
                    {"version":1,"aspect":2.0,"source":"silhouette","reason":null,"parts":[{"polygon":[[0,1],[0,0],[1,0],[1,1]]}],
                    "paint":{"width":4,"height":2,"edge":0,"regions":[{"id":0,"color":"#ff0000","soft":"#ee6666"},{"id":1,"color":"#0000ff","soft":"#6666ee"}],"labels":[0,4,1,4],"mask":[0,8]}}
                    """;
                String look="{\"version\":1,\"regions\":{\"0\":\"#ff0000\",\"1\":\"#00ff00\"},\"edge\":null,\"pattern\":null,\"stickers\":[],\"finish\":\"glossy\"}";
                jdbc.update("INSERT INTO drawn_vehicles(id,owner_player_id,name,generator_version,mesh_json,look_json,model_code,business_operation_id) VALUES (?,?,'QA car',1,CAST(? AS jsonb),CAST(? AS jsonb),'open-common',?)",car,player,mesh,look,op);
                jdbc.update("INSERT INTO player_driving_licenses(player_id) VALUES (?)",player);
                var active=new ApiClient(port).send("PUT","/api/v1/me/drawn-vehicles/"+car+"/active",null,owner.get("cookie").toString());
                org.junit.jupiter.api.Assertions.assertEquals(200,active.status());
            }
            jdbc.update("INSERT INTO friendships(requester_id,addressee_id,status,accepted_at) VALUES (?,?,'ACCEPTED',now())",UUID.fromString(u.get("id").toString()),UUID.fromString(a.get("id").toString()));
        }
        Thread worker=new Thread(this::worker,"conversation-local-fixture-worker");worker.setDaemon(true);worker.start();
        // The owned QA accounts skip mandatory noninterruptible story objectives so a real interruptible life task can be observed.
        for(var agent:List.of(a,b)){
            UUID id=UUID.fromString(agent.get("id").toString());
            org.mockito.Mockito.doReturn(Map.of("complete",true)).when(accounts).requiredActivities(id);
            org.mockito.Mockito.doReturn(Map.of("execution",Map.of("paused",true))).when(storyPlan).plan(id);
        }
        var ready=Map.of("port",port,"login",u.get("login"),"otherLogin",v.get("login"),"password","testpassword1","agents",List.of(Map.of("id",a.get("id"),"name",a.get("name")),Map.of("id",b.get("id"),"name",b.get("name"))));
        Files.writeString(dir.resolve("ready.json"),json.writeValueAsString(ready));
        try {
            long seconds=Math.max(60,Math.min(1800,Long.parseLong(System.getenv().getOrDefault("CONVERSATION_QA_SECONDS","900"))));
            long until=System.currentTimeMillis()+seconds*1000;
            long nextBeat=0;String lastActivity="";
            while(System.currentTimeMillis()<until && !Files.exists(dir.resolve("stop"))){
                String activity=Files.exists(dir.resolve("activity"))?Files.readString(dir.resolve("activity")).strip():"fishing";
                if("runner".equals(activity)){
                    if(!"runner".equals(lastActivity)){
                        for(var s:sockets)s.sendClose(WebSocket.NORMAL_CLOSURE,"real runner takeover");
                        for(var agent:List.of(a,b))jdbc.update("UPDATE agent_leases SET expires_at=now()-interval '1 second' WHERE player_id=? AND holder='conversation-qa'",UUID.fromString(agent.get("id").toString()));
                        lastActivity="runner";
                    }
                    var positions=island.conversationResidents().stream().filter(r->r.playerId().toString().equals(a.get("id").toString())||r.playerId().toString().equals(b.get("id").toString()))
                            .map(r->Map.of("id",r.playerId(),"name",r.name(),"x",r.x(),"z",r.z(),"place",r.place())).toList();
                    Files.writeString(dir.resolve("positions.json"),json.writeValueAsString(positions));
                    Map<String,Object> transport=new LinkedHashMap<>();transport.put("agent",island.conversationVehicle(UUID.fromString(a.get("id").toString())));transport.put("user",island.conversationVehicle(UUID.fromString(u.get("id").toString())));
                    Files.writeString(dir.resolve("transport.json"),json.writeValueAsString(transport));Thread.sleep(250);continue;
                }
                if(!Set.of("fishing","explore","idle").contains(activity))activity="idle";
                if(System.currentTimeMillis()>nextBeat || !activity.equals(lastActivity)){
                    for(var agent:List.of(a,b)){
                        var api=new ApiClient(port);String cookie=agent.get("cookie").toString();
                        var lease=api.send("POST","/api/v1/agent/lease",Map.of("holder","conversation-qa","ttlSeconds",600),cookie);
                        api.send("POST","/api/v1/agent/heartbeat",Map.of("activity",activity,"state",activity.equals("fishing")?"fishing":"free","place","world","fencingToken",lease.body().get("token")),cookie);
                    }
                    nextBeat=System.currentTimeMillis()+30_000;lastActivity=activity;
                }
                Thread.sleep(250);
            }
        } finally {
            running=false;for(var s:sockets)s.sendClose(WebSocket.NORMAL_CLOSURE,"fixture done");worker.interrupt();
            Files.deleteIfExists(dir.resolve("ready.json"));
        }
    }
}
