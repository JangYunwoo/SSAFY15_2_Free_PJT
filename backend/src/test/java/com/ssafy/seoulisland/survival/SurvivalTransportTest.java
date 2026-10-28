package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import java.net.URI;
import java.net.http.*;
import java.nio.file.Files;
import java.security.Principal;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import jakarta.servlet.*;
import jakarta.servlet.http.*;
import org.apache.catalina.startup.Tomcat;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.context.annotation.*;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.web.context.support.AnnotationConfigWebApplicationContext;
import org.springframework.web.servlet.DispatcherServlet;
import org.springframework.web.servlet.config.annotation.EnableWebMvc;
import org.springframework.web.socket.config.annotation.*;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** DB 없이 실제 Tomcat 2·4·6인 WebSocket 연결의 메시지 교환을 검증한다. 인증 주입은 테스트 컨텍스트에만 있다. */
class SurvivalTransportTest {
    @Configuration @EnableWebMvc @Import(SurvivalSocketConfig.class)
    static class App {
        @Bean JsonMapper mapper(){return JsonMapper.builder().build();}
        @Bean SurvivalService service(JsonMapper mapper){return new SurvivalService(mapper);}
        @Bean SurvivalSocket socket(SurvivalService service,JsonMapper mapper){return new SurvivalSocket(service,mapper);}
    }
    static final class Inbox implements WebSocket.Listener {
        final BlockingQueue<String> messages=new LinkedBlockingQueue<>();final StringBuilder partial=new StringBuilder();
        @Override public void onOpen(WebSocket socket){socket.request(1);}
        @Override public CompletionStage<?> onText(WebSocket socket,CharSequence text,boolean last){partial.append(text);if(last){messages.add(partial.toString());partial.setLength(0);}socket.request(1);return null;}
        JsonNode take(JsonMapper mapper) throws Exception {String text=messages.poll(5,TimeUnit.SECONDS);assertThat(text).as("서버 응답").isNotNull();return mapper.readTree(text);}
    }
    @ParameterizedTest @ValueSource(ints={2,4,6})
    void realSocketsShareCountdownWorldAndPersonalEqualExperience(int count) throws Exception {
        Tomcat tomcat=new Tomcat();tomcat.setBaseDir(Files.createTempDirectory("survival-tomcat-").toString());tomcat.setPort(0);
        var context=tomcat.addContext("",Files.createTempDirectory("survival-web-").toString());tomcat.getConnector();
        context.addServletContainerInitializer(new org.apache.tomcat.websocket.server.WsSci(),Set.of());
        // 운영은 Spring Security 세션 인증을 사용한다. 이 필터는 테스트 플레이어만 서블릿 principal로 제공한다.
        Map<String,PlayerPrincipal> identities=new HashMap<>();
        var definition=new org.apache.tomcat.util.descriptor.web.FilterDef();definition.setFilterName("testIdentity");definition.setFilter((request,response,chain)->{
            HttpServletRequest http=(HttpServletRequest)request;var player=identities.get(http.getHeader("X-Test-Player"));
            Principal principal=player==null?null:UsernamePasswordAuthenticationToken.authenticated(player,null,List.of());
            chain.doFilter(new HttpServletRequestWrapper(http){@Override public Principal getUserPrincipal(){return principal;}},response);
        });definition.setAsyncSupported("true");context.addFilterDef(definition);
        var mapping=new org.apache.tomcat.util.descriptor.web.FilterMap();mapping.setFilterName("testIdentity");mapping.addURLPattern("/*");context.addFilterMap(mapping);
        var spring=new AnnotationConfigWebApplicationContext();spring.register(App.class);
        spring.getEnvironment().getPropertySources().addFirst(new org.springframework.core.env.MapPropertySource("survival-test",Map.of("app.cors.allowed-origins","http://localhost")));
        var servlet=Tomcat.addServlet(context,"dispatcher",new DispatcherServlet(spring));servlet.setLoadOnStartup(1);servlet.setAsyncSupported(true);context.addServletMappingDecoded("/","dispatcher");
        WebSocket sa=null,sb=null;List<WebSocket> extras=new ArrayList<>();List<Inbox> extraInboxes=new ArrayList<>();
        try {
            tomcat.start();var service=spring.getBean(SurvivalService.class);var mapper=spring.getBean(JsonMapper.class);var fixtures=new SurvivalServiceTest();
            PlayerPrincipal a=fixtures.player(),b=fixtures.player();identities.put("a",a);identities.put("b",b);
            UUID id=(UUID)service.create(a,"연결 테스트",count,fixtures.art(),null).get("id");service.join(b,id,fixtures.art(),null);
            List<PlayerPrincipal> team=new ArrayList<>(List.of(a,b));
            for(int n=2;n<count;n++){var p=fixtures.player();team.add(p);identities.put("extra"+n,p);service.join(p,id,fixtures.art(),null);}
            URI url=URI.create("ws://localhost:"+tomcat.getConnector().getLocalPort()+"/ws/survival/"+id);
            var ia=new Inbox();var ib=new Inbox();var http=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
            sa=http.newWebSocketBuilder().header("X-Test-Player","a").header("Origin","http://localhost").buildAsync(url,ia).get(5,TimeUnit.SECONDS);
            sb=http.newWebSocketBuilder().header("X-Test-Player","b").header("Origin","http://localhost").buildAsync(url,ib).get(5,TimeUnit.SECONDS);
            assertThat(ia.take(mapper).path("room").path("you").asText()).isEqualTo(a.playerId().toString());assertThat(ib.take(mapper).path("t").asText()).isEqualTo("welcome");
            for(int n=2;n<count;n++){
                var inbox=new Inbox();extraInboxes.add(inbox);
                var socket=http.newWebSocketBuilder().header("X-Test-Player","extra"+n).header("Origin","http://localhost").buildAsync(url,inbox).get(5,TimeUnit.SECONDS);extras.add(socket);
                assertThat(inbox.take(mapper).path("room").path("players").size()).isEqualTo(count);
                socket.sendText("{\"t\":\"ready\",\"ready\":true}",true).join();
            }
            sa.sendText("{\"t\":\"ready\",\"ready\":true}",true).join();sb.sendText("{\"t\":\"ready\",\"ready\":true}",true).join();
            long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(5);
            while(!service.room(id).players.values().stream().allMatch(p->p.ready)&&System.nanoTime()<until)Thread.sleep(10);
            sa.sendText("{\"t\":\"start\"}",true).join();until=System.nanoTime()+TimeUnit.SECONDS.toNanos(5);
            while(service.room(id).phase.equals("waiting")&&System.nanoTime()<until)Thread.sleep(10);
            assertThat(service.room(id).phase).isEqualTo("countdown");
            var r=service.room(id);synchronized(r){r.startsAt=System.currentTimeMillis()-1;r.spawnAt=Double.MAX_VALUE;var mob=new SurvivalMatch.Mob();mob.contributors.addAll(team.stream().map(PlayerPrincipal::playerId).toList());r.award(mob,b.playerId(),System.currentTimeMillis());}
            service.tick();JsonNode av=ia.take(mapper).path("room"),bv=ib.take(mapper).path("room");
            assertThat(av.path("phase").asText()).isEqualTo("playing");assertThat(bv.path("phase").asText()).isEqualTo("playing");
            for(JsonNode p:av.path("players"))assertThat(p.path("xp").asDouble()).isEqualTo(12.0/count);
            assertThat(av.path("players").size()).isEqualTo(count);
            for(var inbox:extraInboxes){var v=inbox.take(mapper).path("room");assertThat(v.path("players")).isEqualTo(av.path("players"));assertThat(v.path("enemies")).isEqualTo(av.path("enemies"));}
            assertThat(av.path("players")).isEqualTo(bv.path("players"));assertThat(av.path("enemies")).isEqualTo(bv.path("enemies"));
            synchronized(r){var p=r.member(a.playerId());p.level=10;p.pending=1;p.rewardLevels.add(10);r.openUpgrade(p,System.currentTimeMillis());}
            service.tick();av=ia.take(mapper).path("room");bv=ib.take(mapper).path("room");
            JsonNode own=null;
            for(JsonNode p:av.path("players"))if(p.path("id").asText().equals(a.playerId().toString()))own=p;
            assertThat(own).isNotNull();assertThat(own.path("choices").size()).isEqualTo(3);
            for(JsonNode card:own.path("choices")){assertThat(card.path("id").asText()).isNotBlank();assertThat(card.path("kind").asText()).isNotBlank();assertThat(card.path("rarity").asText()).isIn("common","rare","legendary");assertThat(card.path("level").asInt()).isEqualTo(10);}
            for(JsonNode p:bv.path("players"))assertThat(p.path("choices").size()).isZero();
        } finally {for(var socket:extras)socket.abort();if(sa!=null)sa.abort();if(sb!=null)sb.abort();tomcat.stop();tomcat.destroy();spring.close();}
    }
}
