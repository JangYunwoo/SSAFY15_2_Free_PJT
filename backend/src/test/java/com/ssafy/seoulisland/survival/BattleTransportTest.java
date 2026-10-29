package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.net.URI;
import java.net.http.*;
import java.nio.file.Files;
import java.security.Principal;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import jakarta.servlet.http.*;
import org.apache.catalina.startup.Tomcat;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.*;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.web.context.support.AnnotationConfigWebApplicationContext;
import org.springframework.web.servlet.DispatcherServlet;
import org.springframework.web.servlet.config.annotation.EnableWebMvc;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Four actual Tomcat sockets; identity injection and the persistence mock exist ONLY in this test. */
class BattleTransportTest {
    @Configuration @EnableWebMvc @Import(BattleSocketConfig.class)
    static class App {
        @Bean JsonMapper mapper(){return new JsonMapper();}
        @Bean BattleStore store(JsonMapper mapper){BattleStore s=mock(BattleStore.class);when(s.bank(any())).thenReturn(mapper.readTree("{}"));return s;}
        @Bean BattleService service(BattleStore store,JsonMapper mapper){return new BattleService(store,mapper);}
        @Bean BattleSocket socket(BattleService s,JsonMapper mapper){return new BattleSocket(s,mapper);}
    }
    static class Inbox implements WebSocket.Listener {
        final BlockingQueue<String> queue=new LinkedBlockingQueue<>();final StringBuilder text=new StringBuilder();
        public void onOpen(WebSocket s){s.request(1);}
        public CompletionStage<?> onText(WebSocket s,CharSequence chunk,boolean last){text.append(chunk);if(last){queue.add(text.toString());text.setLength(0);}s.request(1);return null;}
        JsonNode take(JsonMapper mapper)throws Exception{String value=queue.poll(5,TimeUnit.SECONDS);assertThat(value).isNotNull();return mapper.readTree(value);}
    }
    @Test void fourRealSocketsStartEmptyPickupAndIgnoreSpoofedPlayerId() throws Exception {
        Tomcat tomcat=new Tomcat();tomcat.setBaseDir(Files.createTempDirectory("battle-tomcat-").toString());tomcat.setPort(0);
        var context=tomcat.addContext("",Files.createTempDirectory("battle-web-").toString());tomcat.getConnector();
        context.addServletContainerInitializer(new org.apache.tomcat.websocket.server.WsSci(),Set.of());
        Map<String,PlayerPrincipal> identities=new ConcurrentHashMap<>();
        var definition=new org.apache.tomcat.util.descriptor.web.FilterDef();definition.setFilterName("testIdentity");definition.setAsyncSupported("true");
        definition.setFilter((request,response,chain)->{HttpServletRequest http=(HttpServletRequest)request;var player=identities.get(http.getHeader("X-Test-Player"));Principal principal=player==null?null:UsernamePasswordAuthenticationToken.authenticated(player,null,List.of());chain.doFilter(new HttpServletRequestWrapper(http){@Override public Principal getUserPrincipal(){return principal;}},response);});
        context.addFilterDef(definition);var mapping=new org.apache.tomcat.util.descriptor.web.FilterMap();mapping.setFilterName("testIdentity");mapping.addURLPattern("/*");context.addFilterMap(mapping);
        var spring=new AnnotationConfigWebApplicationContext();spring.register(App.class);
        spring.getEnvironment().getPropertySources().addFirst(new org.springframework.core.env.MapPropertySource("test",Map.of("app.cors.allowed-origins","http://localhost")));
        var servlet=Tomcat.addServlet(context,"dispatcher",new DispatcherServlet(spring));servlet.setLoadOnStartup(1);servlet.setAsyncSupported(true);context.addServletMappingDecoded("/","dispatcher");
        List<WebSocket> sockets=new ArrayList<>();
        try{
            tomcat.start();var service=spring.getBean(BattleService.class);var mapper=spring.getBean(JsonMapper.class);
            List<PlayerPrincipal> people=new ArrayList<>();UUID roomId=null;List<Inbox> inboxes=new ArrayList<>();
            for(int i=0;i<4;i++){
                PlayerPrincipal p=new PlayerPrincipal(UUID.randomUUID(),UUID.randomUUID(),"참가자"+i);people.add(p);identities.put("p"+i,p);
                JsonNode joined=mapper.valueToTree(service.queue(p,null));roomId=UUID.fromString(joined.path("id").asText());
            }
            URI url=URI.create("ws://localhost:"+tomcat.getConnector().getLocalPort()+"/ws/battle/"+roomId);
            HttpClient http=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
            for(int i=0;i<4;i++){Inbox box=new Inbox();inboxes.add(box);WebSocket socket=http.newWebSocketBuilder().header("X-Test-Player","p"+i).header("Origin","http://localhost").buildAsync(url,box).get(5,TimeUnit.SECONDS);sockets.add(socket);JsonNode welcome=box.take(mapper);assertThat(welcome.path("room").path("you").asText()).isEqualTo(people.get(i).playerId().toString());}
            var r=service.room(roomId);synchronized(r){r.lastBroadcast=System.currentTimeMillis()+5_000;}
            for(WebSocket socket:sockets)socket.sendText("{\"t\":\"ready\",\"ready\":true}",true).join();
            long readyDeadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(5);while(!r.canStart()&&System.nanoTime()<readyDeadline)Thread.sleep(10);
            sockets.getFirst().sendText("{\"t\":\"start\"}",true).join();
            long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(5);
            while(r.phase.equals("waiting")&&System.nanoTime()<deadline){service.tick();Thread.sleep(10);}
            assertThat(r.phase).isEqualTo("countdown");
            synchronized(r){r.startsAt=System.currentTimeMillis()-100;r.lastBroadcast=0;}service.tick();
            for(int i=0;i<4;i++){
                JsonNode snapshot=inboxes.get(i).take(mapper);assertThat(snapshot.path("room").path("phase").asText()).isEqualTo("playing");
                for(JsonNode p:snapshot.path("room").path("players"))if(p.path("id").asText().equals(people.get(i).playerId().toString())){assertThat(p.path("weapon").isNull()).isTrue();assertThat(p.path("guns").get(0).isNull()).isTrue();assertThat(p.path("heals").asInt()).isZero();}
            }
            int lootId; synchronized(r){var p=r.member(people.getFirst().playerId());var item=r.loot.stream().filter(it->it.type.equals("gun")&&Math.hypot(it.x-p.x,it.z-p.z)<12).findFirst().orElseThrow();p.x=item.x;p.z=item.z;lootId=item.id;}
            sockets.getFirst().sendText("{\"t\":\"action\",\"kind\":\"pickup\",\"target\":"+lootId+",\"playerId\":\""+people.get(1).playerId()+"\"}",true).join();
            deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(5);while(r.member(people.getFirst().playerId()).gun()==null&&System.nanoTime()<deadline)Thread.sleep(10);
            assertThat(r.member(people.getFirst().playerId()).gun()).isNotNull();assertThat(r.member(people.get(1).playerId()).gun()).isNull();
            // Exercise the actual JSON/socket boundary, including the new focus-cancel bit.
            var shooter=r.member(people.getFirst().playerId());
            synchronized(r){shooter.x=0;shooter.z=100;shooter.guns[shooter.slot]=new BattleMatch.Gun("rifle");shooter.fireAt=0;}
            sockets.getFirst().sendText("{\"t\":\"input\",\"seq\":1,\"x\":0,\"z\":0,\"yaw\":0,\"pitch\":0.1,\"fire\":true}",true).join();
            sockets.getFirst().sendText("{\"t\":\"input\",\"seq\":2,\"x\":0,\"z\":0,\"yaw\":1.4,\"pitch\":0.3,\"fire\":false}",true).join();
            waitForInput(r,shooter,2);
            synchronized(r){r.tick(r.lastStep+50);assertThat(shooter.gun().magazine).isEqualTo(23);
                assertThat(r.worldEvents.stream().filter(e->e.get("type").equals("shot")).findFirst().orElseThrow()).containsEntry("yaw",0.0).containsEntry("pitch",.1);}
            sockets.getFirst().sendText("{\"t\":\"input\",\"seq\":3,\"x\":0,\"z\":0,\"yaw\":0,\"pitch\":0,\"fire\":true}",true).join();
            sockets.getFirst().sendText("{\"t\":\"input\",\"seq\":4,\"x\":0,\"z\":0,\"yaw\":0,\"pitch\":0,\"fire\":false,\"cancelFire\":true}",true).join();
            waitForInput(r,shooter,4);
            synchronized(r){assertThat(shooter.fireIntent).isNull();shooter.fireAt=0;r.tick(r.lastStep+50);assertThat(shooter.gun().magazine).isEqualTo(23);}
            verify(spring.getBean(BattleStore.class)).startedSnapshot(BattleStore.startOf(r));
        }finally{for(WebSocket s:sockets)s.abort();tomcat.stop();tomcat.destroy();spring.close();}
    }
    static void waitForInput(BattleMatch room,BattleMatch.Fighter player,long seq)throws Exception{
        long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(5);
        while(System.nanoTime()<deadline){synchronized(room){if(player.lastSeq==seq)return;}Thread.sleep(10);}
        throw new AssertionError("Socket input sequence not received: "+seq);
    }
}
