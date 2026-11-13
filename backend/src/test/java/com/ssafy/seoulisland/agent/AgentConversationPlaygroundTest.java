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
import tools.jackson.databind.json.JsonMapper;

/** Opt-in owned local QA fixture. Real server, auth, WebSockets and plan-worker/Ollama path. */
@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.DEFINED_PORT, properties={
        "server.port=18145","app.npc.enabled=false","app.npc.mode=direct","app.agents.conversation.relay-enabled=true",
        "app.cors.allowed-origins=http://127.0.0.1:5179,http://localhost:5179","app.worker.autostart=false","app.npc.relay-autostart=false",
        "app.worker.credentials=conversation-fixture:local-fixture-not-production-secret"})
@ActiveProfiles({"test","local"})
@ContextConfiguration(initializers={PostgresInitializer.class,S3MockInitializer.class})
@EnabledIfEnvironmentVariable(named="CONVERSATION_PLAYGROUND",matches="1")
class AgentConversationPlaygroundTest {
    @Autowired JdbcTemplate jdbc;
    @Value("${local.server.port}") int port;
    final JsonMapper json=JsonMapper.builder().build();
    final HttpClient http=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();
    final List<WebSocket> sockets=new ArrayList<>();
    volatile boolean running=true;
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
            var response=http.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:11434/api/chat")).timeout(Duration.ofSeconds(30)).header("Content-Type","application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(payload))).build(),HttpResponse.BodyHandlers.ofString());
            String content=json.readTree(response.body()).path("message").path("content").asString();
            api.sendWithHeaders("POST","/api/internal/v1/npc-llm/"+job.body().get("jobId")+"/complete",Map.of("content",content),workerHeaders);
        } catch(Exception error) {if(running)System.out.println("CONVERSATION_FIXTURE_WORKER "+error.getClass().getSimpleName());}
    }
    @Test @org.junit.jupiter.api.Timeout(value=20,unit=TimeUnit.MINUTES)
    void ownedBrowserFixture() throws Exception {
        Path dir=Path.of(System.getenv("CONVERSATION_QA_DIR"));Files.createDirectories(dir);
        var u=account("convfixtureuser","대화검증자");
        var a=account("convfixturea","다온");var b=account("convfixtureb","누리");
        // Connect as normal members, then use the supported live card registration path.
        resident(a,0,0);resident(b,2,0);Thread.sleep(1000);
        for(var user:List.of(a,b))jdbc.update("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?,?,CAST(? AS jsonb))",user.get("login"),user.get("name"),"{\"summary\":\"차분하고 친근함\",\"speech\":\"짧고 깔끔한 말투\"}");
        Thread worker=new Thread(this::worker,"conversation-local-fixture-worker");worker.setDaemon(true);worker.start();
        var ready=Map.of("port",port,"login",u.get("login"),"password","testpassword1","agents",List.of(Map.of("id",a.get("id"),"name",a.get("name")),Map.of("id",b.get("id"),"name",b.get("name"))));
        Files.writeString(dir.resolve("ready.json"),json.writeValueAsString(ready));
        try {
            long until=System.currentTimeMillis()+15*60_000;
            while(System.currentTimeMillis()<until && !Files.exists(dir.resolve("stop")))Thread.sleep(250);
        } finally {
            running=false;for(var s:sockets)s.sendClose(WebSocket.NORMAL_CLOSURE,"fixture done");worker.interrupt();
            Files.deleteIfExists(dir.resolve("ready.json"));
        }
    }
}
