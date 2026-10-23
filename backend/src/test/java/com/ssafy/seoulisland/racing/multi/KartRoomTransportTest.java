package com.ssafy.seoulisland.racing.multi;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.WebSocket;
import java.nio.file.Files;
import java.security.Principal;
import java.time.Duration;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;

import org.apache.catalina.startup.Tomcat;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.web.context.support.AnnotationConfigWebApplicationContext;
import org.springframework.web.servlet.DispatcherServlet;
import org.springframework.web.servlet.config.annotation.EnableWebMvc;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 18단계: DB 없이 실제 Tomcat WebSocket 두 개로 준비 · 출발 · 위치 보고 · snap · 역순 무시 · 상태 동기화. */
class KartRoomTransportTest {
    @Configuration
    @EnableWebMvc
    @Import(KartRoomSocketConfig.class)
    static class App {
        @Bean JsonMapper mapper() { return JsonMapper.builder().build(); }
        @Bean KartRoomService service(JsonMapper mapper) { return new KartRoomService(mapper, null, null, null); }
        @Bean KartRoomSocket socket(KartRoomService service, JsonMapper mapper) { return new KartRoomSocket(service, mapper); }
    }

    static final class Inbox implements WebSocket.Listener {
        final BlockingQueue<String> messages = new LinkedBlockingQueue<>();
        final StringBuilder partial = new StringBuilder();
        @Override public void onOpen(WebSocket socket) { socket.request(1); }
        @Override public CompletionStage<?> onText(WebSocket socket, CharSequence text, boolean last) {
            partial.append(text);
            if (last) { messages.add(partial.toString()); partial.setLength(0); }
            socket.request(1);
            return null;
        }
        JsonNode next(JsonMapper mapper, String type) throws Exception {
            long until = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
            while (System.nanoTime() < until) {
                String text = messages.poll(200, TimeUnit.MILLISECONDS);
                if (text == null) continue;
                JsonNode m = mapper.readTree(text);
                if (m.path("t").asString().equals(type)) return m;
            }
            throw new AssertionError("no " + type);
        }
    }

    @Test
    void 두_소켓이_같은_방을_보고_서버가_위치를_검사한다() throws Exception {
        Tomcat tomcat = new Tomcat();
        tomcat.setBaseDir(Files.createTempDirectory("kart-tomcat-").toString());
        tomcat.setPort(0);
        var context = tomcat.addContext("", Files.createTempDirectory("kart-web-").toString());
        tomcat.getConnector();
        context.addServletContainerInitializer(new org.apache.tomcat.websocket.server.WsSci(), Set.of());
        Map<String, PlayerPrincipal> identities = new HashMap<>();
        var definition = new org.apache.tomcat.util.descriptor.web.FilterDef();
        definition.setFilterName("testIdentity");
        definition.setFilter((request, response, chain) -> {
            HttpServletRequest http = (HttpServletRequest) request;
            var player = identities.get(http.getHeader("X-Test-Player"));
            Principal principal = player == null ? null : UsernamePasswordAuthenticationToken.authenticated(player, null, List.of());
            chain.doFilter(new HttpServletRequestWrapper(http) { @Override public Principal getUserPrincipal() { return principal; } }, response);
        });
        definition.setAsyncSupported("true");
        context.addFilterDef(definition);
        var mapping = new org.apache.tomcat.util.descriptor.web.FilterMap();
        mapping.setFilterName("testIdentity");
        mapping.addURLPattern("/*");
        context.addFilterMap(mapping);
        var spring = new AnnotationConfigWebApplicationContext();
        spring.register(App.class);
        spring.getEnvironment().getPropertySources().addFirst(new org.springframework.core.env.MapPropertySource("kart-test", Map.of("app.cors.allowed-origins", "http://localhost")));
        var servlet = Tomcat.addServlet(context, "dispatcher", new DispatcherServlet(spring));
        servlet.setLoadOnStartup(1);
        servlet.setAsyncSupported(true);
        context.addServletMappingDecoded("/", "dispatcher");
        WebSocket sa = null, sb = null;
        try {
            tomcat.start();
            var service = spring.getBean(KartRoomService.class);
            var mapper = spring.getBean(JsonMapper.class);
            PlayerPrincipal a = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "에이"), b = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "비");
            identities.put("a", a);
            identities.put("b", b);
            UUID id = (UUID) service.create(a, "연결", "RANKED", "rookie", 2, null).get("id");
            service.join(b, id, null);
            URI url = URI.create("ws://localhost:" + tomcat.getConnector().getLocalPort() + "/ws/kart-race/" + id);
            var ia = new Inbox();
            var ib = new Inbox();
            var http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
            sa = http.newWebSocketBuilder().header("X-Test-Player", "a").header("Origin", "http://localhost").buildAsync(url, ia).get(5, TimeUnit.SECONDS);
            sb = http.newWebSocketBuilder().header("X-Test-Player", "b").header("Origin", "http://localhost").buildAsync(url, ib).get(5, TimeUnit.SECONDS);
            assertThat(ia.next(mapper, "welcome").path("room").path("me").asString()).isEqualTo(a.playerId().toString());
            ib.next(mapper, "welcome");
            sa.sendText("{\"t\":\"ready\",\"ready\":true}", true).join();
            sb.sendText("{\"t\":\"ready\",\"ready\":true}", true).join();
            sb.sendText("{\"t\":\"start\"}", true).join(); // 방장이 아님
            assertThat(ib.next(mapper, "denied").path("message").asString()).contains("방장");
            waitUntil(() -> service.room(id).players.values().stream().allMatch(p -> p.ready));
            sa.sendText("{\"t\":\"start\"}", true).join();
            waitUntil(() -> "countdown".equals(service.room(id).phase));
            KartRoomMatch r = service.room(id);
            synchronized (r) { r.startAt = System.currentTimeMillis() - 10; for (var p : r.players.values()) p.lastAt = r.startAt - 500; }
            service.tick();
            JsonNode state = ia.next(mapper, "state");
            assertThat(state.path("room").path("phase").asString()).isEqualTo("racing");
            KartRoomMatch.Racer ra = r.players.get(a.playerId());
            int j = r.kart().wrap(ra.index + 3);
            // 정상 한 걸음 → 받음 · 순간이동 → snap · 같은 seq 다시 → 무시
            sa.sendText(mapper.writeValueAsString(Map.of("t", "pos", "seq", 1, "x", r.kart().x[j], "z", r.kart().z[j], "h", 0, "v", 8)), true).join();
            waitUntil(() -> ra.lastSeq == 1);
            assertThat(ra.x).isEqualTo(r.kart().x[j]);
            sa.sendText(mapper.writeValueAsString(Map.of("t", "pos", "seq", 2, "x", ra.x + 300, "z", ra.z, "h", 0, "v", 8)), true).join();
            JsonNode snap = ia.next(mapper, "snap");
            assertThat(snap.path("x").asDouble()).isEqualTo(r.kart().x[j]);
            sa.sendText(mapper.writeValueAsString(Map.of("t", "pos", "seq", 1, "x", r.kart().x[r.kart().wrap(j + 1)], "z", r.kart().z[r.kart().wrap(j + 1)], "h", 0, "v", 8)), true).join();
            Thread.sleep(200);
            assertThat(ra.x).isEqualTo(r.kart().x[j]);
            // 두 사람 화면이 같은 순위·위치를 받음 (쌓여 있던 지난 상태는 버리고 새로 보낸 것끼리)
            ia.messages.clear(); ib.messages.clear();
            service.tick();
            JsonNode av = ia.next(mapper, "state").path("room"), bv = ib.next(mapper, "state").path("room");
            assertThat(av.path("players")).isEqualTo(bv.path("players"));
            assertThat(av.path("players").size()).isEqualTo(2);
        } finally {
            if (sa != null) sa.abort();
            if (sb != null) sb.abort();
            tomcat.stop();
            tomcat.destroy();
            spring.close();
        }
    }

    interface Check { boolean ok(); }

    static void waitUntil(Check c) throws InterruptedException {
        long until = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
        while (!c.ok() && System.nanoTime() < until) Thread.sleep(10);
        assertThat(c.ok()).isTrue();
    }
}
