package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import java.net.URI;
import java.net.http.*;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.BooleanSupplier;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import com.ssafy.seoulisland.support.PostgresInitializer;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Real HTTP sessions, WebSockets, scheduler and PostgreSQL; scripted clients, not human/browser QA. */
@Tag("postgres")
@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles({"test","local"})
@ContextConfiguration(initializers=PostgresInitializer.class)
class BattleSessionPostgresTest {
    @LocalServerPort int port;
    @Autowired JsonMapper mapper;
    @Autowired JdbcClient db;
    class Browser {
        final java.net.CookieManager cookies=new java.net.CookieManager(null,java.net.CookiePolicy.ACCEPT_ALL);
        final java.net.http.HttpClient http=java.net.http.HttpClient.newBuilder().cookieHandler(cookies).build();
        String token;
        JsonNode call(String method,String path,Object body,int expected) throws Exception {
            var b=java.net.http.HttpRequest.newBuilder(java.net.URI.create("http://localhost:"+port+"/api/v1"+path)).timeout(java.time.Duration.ofSeconds(15));
            if(token!=null)b.header("X-CSRF-TOKEN",token);
            if(body!=null)b.header("Content-Type","application/json");
            var response=http.send(b.method(method,body==null?java.net.http.HttpRequest.BodyPublishers.noBody():java.net.http.HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(body))).build(),java.net.http.HttpResponse.BodyHandlers.ofString());
            assertThat(response.statusCode()).as("%s %s: %s",method,path,response.body()).isEqualTo(expected);
            return response.body().isBlank()?mapper.createObjectNode():mapper.readTree(response.body());
        }
        void csrf() throws Exception {token=call("GET","/auth/csrf",null,200).path("token").asText();}
        void login() throws Exception {
            String name="b"+UUID.randomUUID().toString().replace("-","").substring(0,18);csrf();
            var credentials=Map.of("loginId",name,"password","TestPassword123!","nickname",name.substring(0,8));
            call("POST","/auth/signup",credentials,201);call("POST","/auth/login",credentials,200);csrf();
        }
    }

    class Participant extends Browser implements WebSocket.Listener {
        volatile JsonNode state;
        volatile Throwable failure;
        volatile boolean saved;
        final StringBuilder fragments=new StringBuilder();
        WebSocket socket;
        long sequence;
        String player,room;
        public void onOpen(WebSocket ws){ws.request(1);}
        public CompletionStage<?> onText(WebSocket ws,CharSequence chunk,boolean last){
            fragments.append(chunk);
            if(last){JsonNode message=mapper.readTree(fragments.toString());fragments.setLength(0);
                if(message.has("room")){state=message.path("room");saved=message.path("resultSaved").asBoolean(false);}
            }
            ws.request(1);return null;
        }
        public void onError(WebSocket ws,Throwable error){failure=error;}
        void connect() throws Exception {
            socket=http.newWebSocketBuilder().header("Origin","http://localhost:5173").connectTimeout(Duration.ofSeconds(10))
                .buildAsync(URI.create("ws://localhost:"+port+"/ws/battle/"+room),this).get(15,TimeUnit.SECONDS);
            await(()->state!=null,10,"welcome");
            assertThat(state.path("you").asText()).isEqualTo(player);
            sequence=Math.max(sequence,me().path("ack").asLong(-1)+1);
        }
        JsonNode me(){for(JsonNode row:state.path("players"))if(row.path("id").asText().equals(player))return row;throw new AssertionError("missing own player");}
        void send(Object value){socket.sendText(mapper.writeValueAsString(value),true).join();}
        void reconnect() throws Exception {
            String id=player;double hp=me().path("hp").asDouble();
            socket.sendClose(WebSocket.NORMAL_CLOSURE,"test reconnect").get(5,TimeUnit.SECONDS);
            state=null;connect();assertThat(player).isEqualTo(id);assertThat(me().path("hp").asDouble()).isEqualTo(hp);
        }
    }
    void await(BooleanSupplier condition,int seconds,String label) throws Exception {
        long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(seconds);
        while(!condition.getAsBoolean()&&System.nanoTime()<deadline)Thread.sleep(50);
        assertThat(condition.getAsBoolean()).as(label).isTrue();
    }
    @ParameterizedTest @ValueSource(ints={4,8})
    @org.junit.jupiter.api.Timeout(value=11,unit=TimeUnit.MINUTES)
    void authenticatedMatchFinishesPersistsReconnectsAndRequeues(int count) throws Exception {
        List<Participant> clients=new ArrayList<>();long began=System.nanoTime();
        try {
            for(int i=0;i<count;i++){
                Participant c=new Participant();clients.add(c);c.login();
                c.player=c.call("GET","/me",null,200).path("player").path("id").asText();
                assertThat(c.player).isNotBlank();
                JsonNode joined=c.call("POST","/survival/battle/rooms",Map.of("look",Map.of()),200);
                c.room=joined.path("id").asText();assertThat(c.room).isEqualTo(clients.getFirst().room);
            }
            for(Participant c:clients)c.connect();
            Participant host=clients.getFirst();host.send(Map.of("t","start"));
            await(()->clients.stream().allMatch(c->c.state.path("phase").asText().equals("playing")),15,"all playing");
            for(Participant c:clients){assertThat(c.me().path("weapon").isNull()).isTrue();assertThat(c.me().path("heals").asInt()).isZero();assertThat(c.state.path("duration").asInt()).isEqualTo(count==4?360:480);}
            host.reconnect();
            // Walk normally to the first gun. No direct service calls, state edits, or clock changes.
            long pickupDeadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(15);
            while(clients.stream().anyMatch(c->c.me().path("weapon").isNull())&&System.nanoTime()<pickupDeadline){
                for(Participant c:clients){JsonNode me=c.me();double x=me.path("x").asDouble(),z=me.path("z").asDouble();JsonNode target=null;double distance=Double.MAX_VALUE;
                    for(JsonNode item:c.state.path("loot"))if(item.path("type").asText().equals("gun")){double d=Math.hypot(item.path("x").asDouble()-x,item.path("z").asDouble()-z);if(d<distance){target=item;distance=d;}}
                    double dx=0,dz=0;if(me.path("weapon").isNull()&&target!=null){if(distance<=2)c.send(Map.of("t","action","kind","pickup","target",target.path("id").asInt()));else{dx=(target.path("x").asDouble()-x)/distance;dz=(target.path("z").asDouble()-z)/distance;}}
                    c.send(Map.of("t","input","seq",c.sequence++,"x",dx,"z",dz,"yaw",0,"pitch",0,"fire",false));
                }Thread.sleep(100);
            }
            for(Participant c:clients)assertThat(c.me().path("weapon").isNull()).as("picked gun").isFalse();
            // Stay connected at each loot location; the real shrinking zone resolves the match.
            await(()->clients.stream().allMatch(c->c.saved&&c.state.path("phase").asText().equals("finished")),510,"finished result broadcast");
            UUID match=UUID.fromString(host.room);
            assertThat(db.sql("SELECT status FROM battle_matches WHERE id=?").param(match).query(String.class).single()).isEqualTo("finished");
            assertThat(db.sql("SELECT COUNT(*) FROM battle_results WHERE match_id=?").param(match).query(Integer.class).single()).isEqualTo(count);
            for(Participant c:clients){assertThat(c.failure).isNull();JsonNode history=c.call("GET","/survival/battle/history",null,200).path("items");assertThat(history.size()).isEqualTo(1);assertThat(history.get(0).path("match_id").asText()).isEqualTo(c.room);}
            for(Participant c:clients){String old=c.room;JsonNode next=c.call("POST","/survival/battle/rooms",Map.of("look",Map.of()),200);c.room=next.path("id").asText();assertThat(c.room).isNotEqualTo(old);}
            assertThat(clients.stream().map(c->c.room).distinct().count()).isEqualTo(1);
            for(Participant c:clients)c.call("POST","/survival/battle/rooms/"+c.room+"/leave",null,200);
            assertThat(db.sql("SELECT COUNT(*) FROM battle_results WHERE match_id=?").param(match).query(Integer.class).single()).isEqualTo(count);
            System.out.printf("BATTLE_SESSION_QA participants=%d wallSeconds=%d simulationSeconds=%.2f results=%d reconnect=true requeue=true%n",count,TimeUnit.NANOSECONDS.toSeconds(System.nanoTime()-began),host.state.path("elapsed").asDouble(),count);
        }finally{for(Participant c:clients){if(c.socket!=null)c.socket.abort();if(c.room!=null)try{c.call("POST","/survival/battle/rooms/"+c.room+"/leave",null,200);}catch(Exception ignored){}}}
    }

    @org.junit.jupiter.api.Test
    @org.junit.jupiter.api.Timeout(value=10,unit=TimeUnit.MINUTES)
    void authenticatedSoloBotRoundFinishesWithoutCompetitiveRecordsOrCurrency() throws Exception {
        Participant c=new Participant();long began=System.nanoTime();
        try {
            c.login();c.player=c.call("GET","/me",null,200).path("player").path("id").asText();
            long balance=c.call("GET","/me/wallet",null,200).path("coinBalance").asLong();
            JsonNode joined=c.call("POST","/survival/battle/practice",Map.of("look",Map.of()),200);
            c.room=joined.path("id").asText();assertThat(joined.path("practice").asBoolean()).isTrue();
            assertThat(joined.path("players").size()).isEqualTo(8);
            int bots=0;for(JsonNode row:joined.path("players"))if(row.path("bot").asBoolean())bots++;
            assertThat(bots).isEqualTo(7);c.connect();
            await(()->c.state.path("phase").asText().equals("playing"),15,"practice playing");c.reconnect();
            await(()->c.state.path("phase").asText().equals("finished"),510,"natural bot round finish");
            assertThat(c.failure).isNull();assertThat(c.saved).isFalse();
            UUID match=UUID.fromString(c.room);
            assertThat(db.sql("SELECT COUNT(*) FROM battle_matches WHERE id=?").param(match).query(Integer.class).single()).isZero();
            assertThat(db.sql("SELECT COUNT(*) FROM battle_results WHERE match_id=?").param(match).query(Integer.class).single()).isZero();
            assertThat(c.call("GET","/survival/battle/history",null,200).path("items").size()).isZero();
            assertThat(c.call("GET","/me/wallet",null,200).path("coinBalance").asLong()).isEqualTo(balance);
            String old=c.room;JsonNode next=c.call("POST","/survival/battle/practice",Map.of("look",Map.of()),200);
            c.room=next.path("id").asText();assertThat(c.room).isNotEqualTo(old);assertThat(next.path("practice").asBoolean()).isTrue();
            System.out.printf("BATTLE_BOT_QA humans=1 bots=7 wallSeconds=%d simulationSeconds=%.2f competitiveRows=0 walletUnchanged=true reconnect=true replay=true%n",TimeUnit.NANOSECONDS.toSeconds(System.nanoTime()-began),c.state.path("elapsed").asDouble());
        }finally{if(c.socket!=null)c.socket.abort();if(c.room!=null)c.call("POST","/survival/battle/rooms/"+c.room+"/leave",null,200);}
    }
}
