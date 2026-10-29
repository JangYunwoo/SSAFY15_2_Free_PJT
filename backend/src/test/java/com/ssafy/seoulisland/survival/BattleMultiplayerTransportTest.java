package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import java.net.URI;
import java.net.http.*;
import java.nio.file.*;
import java.security.Principal;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.*;
import jakarta.servlet.http.*;
import org.apache.catalina.startup.Tomcat;
import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.web.context.support.AnnotationConfigWebApplicationContext;
import org.springframework.web.servlet.DispatcherServlet;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Owned four-user Tomcat fixture. Identity/store mocks and position placement are test-only. */
class BattleMultiplayerTransportTest {
    static class Inbox implements WebSocket.Listener {
        final BlockingQueue<String> values=new LinkedBlockingQueue<>();final StringBuilder text=new StringBuilder();
        public void onOpen(WebSocket socket){socket.request(1);}
        public CompletionStage<?> onText(WebSocket socket,CharSequence chunk,boolean last){text.append(chunk);if(last){values.add(text.toString());text.setLength(0);}socket.request(1);return null;}
        JsonNode until(JsonMapper mapper,Predicate<JsonNode> match)throws Exception{long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(5);while(System.nanoTime()<deadline){String value=values.poll(100,TimeUnit.MILLISECONDS);if(value!=null){JsonNode node=mapper.readTree(value);if(match.test(node))return node;}}throw new AssertionError("Expected socket message was not received");}
    }
    static class Fixture implements AutoCloseable {
        final Tomcat tomcat=new Tomcat();final AnnotationConfigWebApplicationContext spring=new AnnotationConfigWebApplicationContext();
        final List<WebSocket> sockets=new ArrayList<>();final List<Inbox> inboxes=new ArrayList<>();final List<PlayerPrincipal> people=new ArrayList<>();
        final Map<String,PlayerPrincipal> identities=new ConcurrentHashMap<>();final BattleService service;final JsonMapper mapper;final BattleMatch room;final URI url;
        Fixture()throws Exception{
            tomcat.setBaseDir(Files.createTempDirectory("battle-multiplayer-").toString());tomcat.setPort(0);var context=tomcat.addContext("",Files.createTempDirectory("battle-multi-web-").toString());tomcat.getConnector();
            context.addServletContainerInitializer(new org.apache.tomcat.websocket.server.WsSci(),Set.of());
            var filter=new org.apache.tomcat.util.descriptor.web.FilterDef();filter.setFilterName("ownedIdentity");filter.setAsyncSupported("true");
            filter.setFilter((request,response,chain)->{HttpServletRequest http=(HttpServletRequest)request;var p=identities.get(http.getHeader("X-Test-Player"));Principal principal=p==null?null:UsernamePasswordAuthenticationToken.authenticated(p,null,List.of());chain.doFilter(new HttpServletRequestWrapper(http){@Override public Principal getUserPrincipal(){return principal;}},response);});
            context.addFilterDef(filter);var mapping=new org.apache.tomcat.util.descriptor.web.FilterMap();mapping.setFilterName("ownedIdentity");mapping.addURLPattern("/*");context.addFilterMap(mapping);
            spring.register(BattleTransportTest.App.class);spring.getEnvironment().getPropertySources().addFirst(new org.springframework.core.env.MapPropertySource("test",Map.of("app.cors.allowed-origins","http://localhost")));
            var servlet=Tomcat.addServlet(context,"dispatcher",new DispatcherServlet(spring));servlet.setLoadOnStartup(1);servlet.setAsyncSupported(true);context.addServletMappingDecoded("/","dispatcher");tomcat.start();
            service=spring.getBean(BattleService.class);mapper=spring.getBean(JsonMapper.class);
            for(int i=0;i<4;i++){var p=new PlayerPrincipal(UUID.randomUUID(),UUID.randomUUID(),"검증자"+i);people.add(p);identities.put("p"+i,p);}
            var created=mapper.valueToTree(service.create(people.getFirst(),null,"멀티플레이 검증","private"));room=service.room(UUID.fromString(created.path("id").asText()));
            for(int i=1;i<4;i++)service.joinCode(people.get(i),room.joinCode,null);
            url=URI.create("ws://localhost:"+tomcat.getConnector().getLocalPort()+"/ws/battle/"+room.id);
            for(int i=0;i<4;i++)connect(i);
        }
        void connect(int index)throws Exception{Inbox box=new Inbox();WebSocket socket=HttpClient.newHttpClient().newWebSocketBuilder().connectTimeout(Duration.ofSeconds(5)).header("Origin","http://localhost").header("X-Test-Player","p"+index).buildAsync(url,box).get(5,TimeUnit.SECONDS);
            if(sockets.size()>index){sockets.set(index,socket);inboxes.set(index,box);}else{sockets.add(socket);inboxes.add(box);}box.until(mapper,n->n.path("t").asText().equals("welcome"));}
        void send(int index,String json){sockets.get(index).sendText(json,true).join();}
        void waitFor(BooleanSupplier condition)throws Exception{long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(5);while(System.nanoTime()<deadline){synchronized(room){if(condition.getAsBoolean())return;}Thread.sleep(10);}throw new AssertionError("Server condition did not settle");}
        void prepare()throws Exception{for(int i=0;i<4;i++)send(i,"{\"t\":\"ready\",\"ready\":true}");waitFor(()->room.players.values().stream().allMatch(p->p.ready));}
        void play()throws Exception{
            prepare();send(0,"{\"t\":\"start\"}");
            long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(5);
            while(System.nanoTime()<deadline){service.tick();synchronized(room){if(room.phase.equals("countdown"))break;}Thread.sleep(10);}
            assertThat(room.phase).isEqualTo("countdown");
            synchronized(room){room.startsAt=System.currentTimeMillis()-100;room.lastBroadcast=0;}
            service.tick();assertThat(room.phase).isEqualTo("playing");
        }
        JsonNode nextState(int index,Predicate<JsonNode> roomMatch)throws Exception{return inboxes.get(index).until(mapper,n->n.path("t").asText().equals("state")&&roomMatch.test(n.path("room"))).path("room");}
        public void close()throws Exception{for(var socket:sockets)socket.abort();tomcat.stop();tomcat.destroy();spring.close();}
    }
    @Test void fourActualSocketsReadyAuthorizeStartReconnectAndTransferHost()throws Exception{
        try(var f=new Fixture()){
            f.send(0,"{\"t\":\"start\"}");assertThat(f.inboxes.getFirst().until(f.mapper,n->n.path("t").asText().equals("denied")).path("message").asText()).contains("준비");
            f.prepare();f.service.tick();assertThat(f.room.phase).isEqualTo("waiting");
            f.send(1,"{\"t\":\"start\",\"playerId\":\""+f.people.getFirst().playerId()+"\"}");assertThat(f.inboxes.get(1).until(f.mapper,n->n.path("t").asText().equals("denied")).path("message").asText()).contains("방장");
            f.play();var peer=f.room.member(f.people.get(1).playerId());
            f.send(1,"{\"t\":\"input\",\"seq\":77,\"fire\":true,\"x\":1}");f.waitFor(()->peer.lastSeq==77);
            f.sockets.get(1).sendClose(WebSocket.NORMAL_CLOSURE,"fixture reconnect").join();f.waitFor(()->!peer.connected());f.connect(1);
            assertThat(peer.connected()).isTrue();assertThat(peer.fire).isFalse();assertThat(peer.ix).isZero();assertThat(peer.processedSeq).isEqualTo(77);
            f.send(1,"{\"t\":\"input\",\"seq\":78,\"x\":0,\"z\":0,\"yaw\":0,\"pitch\":0,\"fire\":false}");f.waitFor(()->peer.lastSeq==78);
            assertThatThrownBy(()->f.service.joinCode(new PlayerPrincipal(UUID.randomUUID(),UUID.randomUUID(),"late"),f.room.joinCode,null)).hasMessageContaining("이미 시작");
            f.service.leave(f.people.getFirst().playerId(),f.room.id);assertThat(f.room.host).isEqualTo(f.people.get(1).playerId());
        }
    }
    @Test void actualSocketShotAudioCarriesRangeDirectionOcclusionWithoutSourceCoordinates()throws Exception{
        try(var f=new Fixture()){
            f.play();var shooter=f.room.member(f.people.getFirst().playerId());var listener=f.room.member(f.people.get(1).playerId());List<Object> cases=new ArrayList<>();
            List<Object[]> placements=new ArrayList<>();
            for(String category:List.of("pistol","rifle","shotgun")){
                double range=BattleAcoustics.range("shot",category);
                for(var sample:List.of(new Object[]{"near",8.0},new Object[]{"mid",25.0},new Object[]{"far",range-2},new Object[]{"outside",range+2}))placements.add(new Object[]{category+"-"+sample[0],category,0.0,100.0,((Number)sample[1]).doubleValue(),100.0,false});
            }
            placements.add(new Object[]{"east","rifle",10.0,100.0,0.0,100.0,false});placements.add(new Object[]{"west","rifle",-10.0,100.0,0.0,100.0,false});placements.add(new Object[]{"front","rifle",0.0,90.0,0.0,100.0,false});placements.add(new Object[]{"rear","rifle",0.0,108.0,0.0,100.0,false});
            var poi=BattleRules.DATA.path("map").path("environment").path("pois").get(0);double depth=poi.path("localDepth").asDouble(),yaw=poi.path("rotationY").asDouble();
            double sx=poi.path("x").asDouble()+3*Math.cos(yaw)+(depth/2-.8)*Math.sin(yaw),sz=poi.path("z").asDouble()-3*Math.sin(yaw)+(depth/2-.8)*Math.cos(yaw);
            double lx=poi.path("x").asDouble()+3*Math.cos(yaw)+(depth/2+.8)*Math.sin(yaw),lz=poi.path("z").asDouble()-3*Math.sin(yaw)+(depth/2+.8)*Math.cos(yaw);
            placements.add(new Object[]{"occluded-wall","rifle",sx,sz,lx,lz,true});
            placements.add(new Object[]{"open-wall-distance","rifle",0.0,100.0,1.6,100.0,false});
            long sequence=0;
            for(var p:placements){
                synchronized(f.room){f.room.soundEvents.clear();f.room.worldEvents.clear();f.room.bullets.clear();shooter.x=(double)p[2];shooter.z=(double)p[3];listener.x=(double)p[4];listener.z=(double)p[5];listener.hp=100;shooter.guns[0]=new BattleMatch.Gun((String)p[1]);shooter.slot=0;shooter.fireAt=0;BattleMatch.stop(shooter);f.room.lastBroadcast=0;f.room.lastStep=System.currentTimeMillis()-50;}
                f.send(0,"{\"t\":\"input\",\"seq\":"+(++sequence)+",\"fire\":true,\"x\":0,\"z\":0,\"yaw\":0,\"pitch\":0}");long accepted=sequence;f.waitFor(()->shooter.lastSeq==accepted);f.service.tick();
                // Clearing a client inbox cannot remove an earlier state already in an async
                // socket write. First identify this accepted shot's processed owner state,
                // then require the listener packet from that same authoritative frame.
                JsonNode own=f.nextState(0,state->state.path("players").valueStream().anyMatch(player->player.path("id").asText().equals(shooter.id.toString())&&player.path("ack").asLong(-1)>=accepted)
                    &&state.path("effects").valueStream().anyMatch(e->e.path("type").asText().equals("shot")&&e.path("actor").asText().equals(shooter.id.toString())&&e.path("category").asText().equals(p[1])));
                double frameElapsed=own.path("elapsed").asDouble();JsonNode received=f.nextState(1,state->Math.abs(state.path("elapsed").asDouble()-frameElapsed)<1e-9),audio=received.path("audio");
                long soundId;synchronized(f.room){soundId=f.room.soundSequence;}
                var heard=BattleAcoustics.hear(listener.x,listener.z,shooter.x,shooter.z,"shot",(String)p[1]);
                assertThat(audio.size()).as((String)p[0]).isEqualTo(heard==null?0:1);assertThat(own.path("audio").isEmpty()).isTrue();assertThat(own.path("effects").valueStream().anyMatch(e->e.path("type").asText().equals("shot"))).isTrue();
                if(heard!=null){var cue=audio.get(0);assertThat(cue.path("id").asLong()).isEqualTo(soundId);assertThat(cue.path("gain").asDouble()).isEqualTo(heard.gain());assertThat(cue.path("bearing").asDouble()).isEqualTo(heard.bearing());assertThat(cue.path("occluded").asBoolean()).isEqualTo((boolean)p[6]);for(String field:List.of("actor","source","name","x","y","z","distance"))assertThat(cue.has(field)).isFalse();}
                cases.add(BattleMatch.map("name",p[0],"kind","shot","category",p[1],"inputSequence",accepted,"authoritativeElapsed",frameElapsed,"shooter",BattleMatch.map("x",shooter.x,"z",shooter.z),"listeners",List.of(BattleMatch.map("id","listener","x",listener.x,"z",listener.z,"yaw",0,"audio",audio),BattleMatch.map("id","shooter-self","x",shooter.x,"z",shooter.z,"yaw",0,"audio",own.path("audio")))));
            }
            Path output=Path.of("build/reports/battle-spatial-audio.json");Files.createDirectories(output.getParent());Files.writeString(output,f.mapper.writeValueAsString(BattleMatch.map("evidenceKind","actual Tomcat WebSocket shot input -> authoritative simulation -> recipient state JSON","fixtureLimit","synthetic test identities and server-controlled placements; no real accounts or natural movement","cases",cases)));
        }
    }
}
