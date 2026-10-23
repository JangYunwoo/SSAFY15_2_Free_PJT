package com.ssafy.seoulisland.soccer;

import static org.assertj.core.api.Assertions.*;
import java.net.*;
import java.net.http.*;
import java.nio.file.Files;
import java.security.Principal;
import java.util.*;
import java.util.concurrent.*;
import jakarta.servlet.http.*;
import org.apache.catalina.startup.Tomcat;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.*;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.context.support.AnnotationConfigWebApplicationContext;
import org.springframework.web.servlet.DispatcherServlet;
import org.springframework.web.servlet.config.annotation.*;
import org.springframework.web.method.support.HandlerMethodArgumentResolver;
import com.ssafy.seoulisland.identity.auth.*;
import com.ssafy.seoulisland.global.error.ApiV1ExceptionHandler;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Actual HTTP room creation plus two WebSockets. Identity injection exists only in this test context. */
class SoccerTransportTest {
    @Configuration @EnableWebMvc @Import({SoccerSocketConfig.class,SoccerController.class,ApiV1ExceptionHandler.class})
    static class App implements WebMvcConfigurer {
        @Bean JsonMapper mapper(){return JsonMapper.builder().build();}
        @Bean SoccerService service(JsonMapper mapper){return new SoccerService(mapper);}
        @Bean SoccerSocket socket(SoccerService service,JsonMapper mapper){return new SoccerSocket(service,mapper);}
        @Override public void addArgumentResolvers(List<HandlerMethodArgumentResolver> resolvers){resolvers.add(new CurrentPlayerArgumentResolver());}
    }
    static class Inbox implements WebSocket.Listener {
        final BlockingQueue<String> messages=new LinkedBlockingQueue<>();final StringBuilder partial=new StringBuilder();
        @Override public void onOpen(WebSocket s){s.request(1);}
        @Override public CompletionStage<?> onText(WebSocket s,CharSequence text,boolean last){partial.append(text);if(last){messages.add(partial.toString());partial.setLength(0);}s.request(1);return null;}
        JsonNode playing(JsonMapper mapper) throws Exception {long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(5);while(System.nanoTime()<until){String m=messages.poll(1,TimeUnit.SECONDS);if(m!=null){JsonNode r=mapper.readTree(m).path("room");if(r.path("phase").asText().equals("playing"))return r;}}throw new AssertionError("경기 상태를 받지 못했어요");}
    }
    void waitFor(java.util.function.BooleanSupplier condition) throws Exception {long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(5);while(!condition.getAsBoolean()&&System.nanoTime()<until)Thread.sleep(10);assertThat(condition.getAsBoolean()).isTrue();}
    JsonNode post(HttpClient http,JsonMapper mapper,String url,String player,String body) throws Exception {var response=http.send(HttpRequest.newBuilder(URI.create(url)).header("X-Test-Player",player).header("Content-Type","application/json").POST(HttpRequest.BodyPublishers.ofString(body)).build(),HttpResponse.BodyHandlers.ofString());assertThat(response.statusCode()).as(response.body()).isEqualTo(200);return mapper.readTree(response.body());}
    @Test void twoAuthenticatedBrowsersShareBallGoalsTimeAndServerOwnedMovement() throws Exception {
        Tomcat tomcat=new Tomcat();tomcat.setBaseDir(Files.createTempDirectory("soccer-tomcat-").toString());tomcat.setPort(0);tomcat.getConnector();var context=tomcat.addContext("",Files.createTempDirectory("soccer-web-").toString());
        context.addServletContainerInitializer(new org.apache.tomcat.websocket.server.WsSci(),Set.of());Map<String,PlayerPrincipal> identities=new ConcurrentHashMap<>();
        var definition=new org.apache.tomcat.util.descriptor.web.FilterDef();definition.setFilterName("testIdentity");definition.setFilter((request,response,chain)->{HttpServletRequest http=(HttpServletRequest)request;var player=identities.get(http.getHeader("X-Test-Player"));var auth=player==null?null:UsernamePasswordAuthenticationToken.authenticated(player,null,List.of());Principal principal=auth;SecurityContextHolder.getContext().setAuthentication(auth);try{chain.doFilter(new HttpServletRequestWrapper(http){@Override public Principal getUserPrincipal(){return principal;}},response);}finally{SecurityContextHolder.clearContext();}});definition.setAsyncSupported("true");context.addFilterDef(definition);var mapping=new org.apache.tomcat.util.descriptor.web.FilterMap();mapping.setFilterName("testIdentity");mapping.addURLPattern("/*");context.addFilterMap(mapping);
        var spring=new AnnotationConfigWebApplicationContext();spring.register(App.class);spring.getEnvironment().getPropertySources().addFirst(new org.springframework.core.env.MapPropertySource("soccer-test",Map.of("app.cors.allowed-origins","http://localhost")));
        var servlet=Tomcat.addServlet(context,"dispatcher",new DispatcherServlet(spring));servlet.setLoadOnStartup(1);servlet.setAsyncSupported(true);context.addServletMappingDecoded("/","dispatcher");WebSocket sa=null,sb=null;
        try {
            tomcat.start();var service=spring.getBean(SoccerService.class);var mapper=spring.getBean(JsonMapper.class);var fixtures=new SoccerServiceTest();var a=fixtures.player();var b=fixtures.player();identities.put("a",a);identities.put("b",b);
            var http=HttpClient.newHttpClient();String base="http://localhost:"+tomcat.getConnector().getLocalPort();
            var created=post(http,mapper,base+"/api/v1/soccer/rooms","a","{\"name\":\"Test match\",\"capacity\":2}");String id=created.path("id").asText();post(http,mapper,base+"/api/v1/soccer/rooms/"+id+"/join","b","{}");
            var ia=new Inbox();var ib=new Inbox();URI url=URI.create(base.replace("http:","ws:")+"/ws/soccer/"+id);
            sa=http.newWebSocketBuilder().header("X-Test-Player","a").header("Origin","http://localhost").buildAsync(url,ia).get(5,TimeUnit.SECONDS);sb=http.newWebSocketBuilder().header("X-Test-Player","b").header("Origin","http://localhost").buildAsync(url,ib).get(5,TimeUnit.SECONDS);
            SoccerMatch room=service.room(UUID.fromString(id));sa.sendText("{\"t\":\"ready\",\"ready\":true}",true).join();sb.sendText("{\"t\":\"ready\",\"ready\":true}",true).join();waitFor(()->{synchronized(room){return room.players.values().stream().allMatch(p->p.ready);}});
            sa.sendText("{\"t\":\"start\"}",true).join();waitFor(()->room.summary().get("phase").equals("countdown"));
            synchronized(room){room.startsAt=System.currentTimeMillis()-1;room.lastTick=System.currentTimeMillis()-50;room.pauseUntil=0;}service.tick();
            sa.sendText("{\"t\":\"input\",\"x\":1,\"z\":0,\"seq\":1,\"blue\":999,\"playerId\":\""+b.playerId()+"\"}",true).join();waitFor(()->{synchronized(room){return room.member(a.playerId()).seq==1;}});
            synchronized(room){room.lastTick=System.currentTimeMillis()-100;}service.tick();
            var av=ia.playing(mapper);var bv=ib.playing(mapper);assertThat(av.path("ball")).isEqualTo(bv.path("ball"));assertThat(av.path("actors")).isEqualTo(bv.path("actors"));assertThat(av.path("remaining")).isEqualTo(bv.path("remaining"));assertThat(av.path("blue").asInt()).isZero();
            synchronized(room){assertThat(room.member(a.playerId()).mx).isEqualTo(1);assertThat(room.member(b.playerId()).mx).isZero();room.goal("B",System.currentTimeMillis());}service.tick();
            assertThat(room.view(a.playerId(),System.currentTimeMillis(),false).get("blue")).isEqualTo(1);assertThat(room.view(b.playerId(),System.currentTimeMillis(),false).get("blue")).isEqualTo(1);
        } finally {if(sa!=null)sa.abort();if(sb!=null)sb.abort();tomcat.stop();tomcat.destroy();spring.close();}
    }
}
