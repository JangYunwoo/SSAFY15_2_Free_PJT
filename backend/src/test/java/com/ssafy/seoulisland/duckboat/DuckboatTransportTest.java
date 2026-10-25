package com.ssafy.seoulisland.duckboat;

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

/** 실제 HTTP 로 방을 만들고 WebSocket 두 개로 같은 레이스를 봄 (테스트 전용 신원 필터 — SoccerTransportTest 와 같은 방식). */
class DuckboatTransportTest {
    @Configuration @EnableWebMvc @Import({DuckboatSocketConfig.class,DuckboatController.class,ApiV1ExceptionHandler.class})
    static class App implements WebMvcConfigurer {
        @Bean JsonMapper mapper(){return JsonMapper.builder().build();}
        @Bean DuckboatService service(JsonMapper mapper){return new DuckboatService(mapper);}
        @Bean DuckboatSocket socket(DuckboatService service,JsonMapper mapper){return new DuckboatSocket(service,mapper);}
        @Override public void addArgumentResolvers(List<HandlerMethodArgumentResolver> resolvers){resolvers.add(new CurrentPlayerArgumentResolver());}
    }
    static class Inbox implements WebSocket.Listener {
        final BlockingQueue<String> messages=new LinkedBlockingQueue<>();final StringBuilder partial=new StringBuilder();
        @Override public void onOpen(WebSocket s){s.request(1);}
        @Override public CompletionStage<?> onText(WebSocket s,CharSequence text,boolean last){partial.append(text);if(last){messages.add(partial.toString());partial.setLength(0);}s.request(1);return null;}
        JsonNode latest(JsonMapper mapper,String phase) throws Exception {JsonNode last=null;long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(5);while(System.nanoTime()<until){String m=messages.poll(200,TimeUnit.MILLISECONDS);if(m!=null){JsonNode r=mapper.readTree(m).path("room");if(r.path("phase").asText().equals(phase))last=r;}else if(last!=null)return last;}if(last!=null)return last;throw new AssertionError(phase+" 상태를 받지 못했어요");}
    }
    void waitFor(java.util.function.BooleanSupplier condition) throws Exception {long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(5);while(!condition.getAsBoolean()&&System.nanoTime()<until)Thread.sleep(10);assertThat(condition.getAsBoolean()).isTrue();}
    JsonNode post(HttpClient http,JsonMapper mapper,String url,String player,String body) throws Exception {var response=http.send(HttpRequest.newBuilder(URI.create(url)).header("X-Test-Player",player).header("Content-Type","application/json").POST(HttpRequest.BodyPublishers.ofString(body)).build(),HttpResponse.BodyHandlers.ofString());assertThat(response.statusCode()).as(response.body()).isEqualTo(200);return mapper.readTree(response.body());}

    @Test void twoBrowsersQuickJoinTheSameRoomAndSeeTheSameServerOwnedRace() throws Exception {
        Tomcat tomcat=new Tomcat();tomcat.setBaseDir(Files.createTempDirectory("duck-tomcat-").toString());tomcat.setPort(0);tomcat.getConnector();var context=tomcat.addContext("",Files.createTempDirectory("duck-web-").toString());
        context.addServletContainerInitializer(new org.apache.tomcat.websocket.server.WsSci(),Set.of());Map<String,PlayerPrincipal> identities=new ConcurrentHashMap<>();
        var definition=new org.apache.tomcat.util.descriptor.web.FilterDef();definition.setFilterName("testIdentity");definition.setFilter((request,response,chain)->{HttpServletRequest http=(HttpServletRequest)request;var player=identities.get(http.getHeader("X-Test-Player"));var auth=player==null?null:UsernamePasswordAuthenticationToken.authenticated(player,null,List.of());Principal principal=auth;SecurityContextHolder.getContext().setAuthentication(auth);try{chain.doFilter(new HttpServletRequestWrapper(http){@Override public Principal getUserPrincipal(){return principal;}},response);}finally{SecurityContextHolder.clearContext();}});definition.setAsyncSupported("true");context.addFilterDef(definition);var mapping=new org.apache.tomcat.util.descriptor.web.FilterMap();mapping.setFilterName("testIdentity");mapping.addURLPattern("/*");context.addFilterMap(mapping);
        var spring=new AnnotationConfigWebApplicationContext();spring.register(App.class);spring.getEnvironment().getPropertySources().addFirst(new org.springframework.core.env.MapPropertySource("duck-test",Map.of("app.cors.allowed-origins","http://localhost")));
        var servlet=Tomcat.addServlet(context,"dispatcher",new DispatcherServlet(spring));servlet.setLoadOnStartup(1);servlet.setAsyncSupported(true);context.addServletMappingDecoded("/","dispatcher");WebSocket sa=null,sb=null;
        try {
            tomcat.start();var service=spring.getBean(DuckboatService.class);var mapper=spring.getBean(JsonMapper.class);var fixtures=new DuckboatServiceTest();var a=fixtures.player();var b=fixtures.player();identities.put("a",a);identities.put("b",b);
            var http=HttpClient.newHttpClient();String base="http://localhost:"+tomcat.getConnector().getLocalPort();
            String id=post(http,mapper,base+"/api/v1/duckboat/quick","a","{}").path("id").asText();
            var joined=post(http,mapper,base+"/api/v1/duckboat/quick","b","{}");assertThat(joined.path("id").asText()).isEqualTo(id);assertThat(joined.path("fillIn").asDouble()).isBetween(29.0,30.0);
            var ia=new Inbox();var ib=new Inbox();URI url=URI.create(base.replace("http:","ws:")+"/ws/duckboat/"+id);
            sa=http.newWebSocketBuilder().header("X-Test-Player","a").header("Origin","http://localhost").buildAsync(url,ia).get(5,TimeUnit.SECONDS);sb=http.newWebSocketBuilder().header("X-Test-Player","b").header("Origin","http://localhost").buildAsync(url,ib).get(5,TimeUnit.SECONDS);
            DuckboatMatch room=service.room(UUID.fromString(id));waitFor(()->{synchronized(room){return room.players.values().stream().allMatch(p->p.socket!=null);}});
            sa.sendText("{\"t\":\"start\"}",true).join();waitFor(()->room.summary().get("phase").equals("countdown"));
            synchronized(room){room.startsAt=System.currentTimeMillis()-1;room.lastTick=room.startsAt;}service.tick();
            for(int s=1;s<=5;s++)sa.sendText("{\"t\":\"tap\",\"seq\":"+s+",\"playerId\":\""+b.playerId()+"\"}",true).join();
            waitFor(()->{synchronized(room){return room.players.get(a.playerId()).seq==5;}});
            Thread.sleep(120);service.tick();
            var av=ia.latest(mapper,"playing");var bv=ib.latest(mapper,"playing");
            assertThat(av.path("seed")).isEqualTo(bv.path("seed"));assertThat(av.path("boats")).isEqualTo(bv.path("boats"));
            int mine=room.players.get(a.playerId()).boat,theirs=room.players.get(b.playerId()).boat;
            assertThat(av.path("boats").get(mine).path("v").asDouble()).isPositive();assertThat(av.path("boats").get(theirs).path("v").asDouble()).isZero();
        } finally {if(sa!=null)sa.abort();if(sb!=null)sb.abort();tomcat.stop();tomcat.destroy();spring.close();}
    }
}
