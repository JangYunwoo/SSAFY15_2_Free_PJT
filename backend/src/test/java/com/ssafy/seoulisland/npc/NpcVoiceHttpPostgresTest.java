package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.when;

import java.net.*;
import java.net.http.*;
import java.time.Duration;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import com.ssafy.seoulisland.support.PostgresInitializer;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Tag("postgres")
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {"app.worker.autostart=false", "app.npc.relay-autostart=false", "app.npc.warmup=false"})
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class NpcVoiceHttpPostgresTest {
    @LocalServerPort int port;
    @Autowired JsonMapper json;
    @Autowired JdbcTemplate jdbc;
    @MockitoBean NpcVoice voice;
    static final String PASSWORD = "TestPassword123!";
    static final Map<String, Object> DESIGN = Map.of("gender", "female", "age", "teenager", "tone", "high", "style", "whisper", "speed", 1.3, "seed", 100);

    class Browser {
        final CookieManager cookies = new CookieManager(null, CookiePolicy.ACCEPT_ALL) {
            @Override public void put(URI uri, Map<String, java.util.List<String>> headers) throws java.io.IOException {
                super.put(uri, headers);
                getCookieStore().getCookies().forEach(cookie -> cookie.setSecure(false));
            }
        };
        final HttpClient http = HttpClient.newBuilder().cookieHandler(cookies).build();
        String token;
        HttpResponse<byte[]> send(String method, String path, Object body) throws Exception {
            var b = HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1" + path)).timeout(Duration.ofSeconds(15));
            if (token != null) b.header("X-CSRF-TOKEN", token);
            if (body != null) b.header("Content-Type", "application/json");
            return http.send(b.method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body))).build(), HttpResponse.BodyHandlers.ofByteArray());
        }
        JsonNode call(String method, String path, Object body, int status) throws Exception {
            var response = send(method, path, body);
            assertThat(response.statusCode()).as("%s %s: %s", method, path, new String(response.body())).isEqualTo(status);
            return response.body().length == 0 ? json.createObjectNode() : json.readTree(response.body());
        }
        void csrf() throws Exception { token = call("GET", "/auth/csrf", null, 200).path("token").asString(); }
        UUID signup() throws Exception {
            String login = "v" + UUID.randomUUID().toString().replace("-", "").substring(0, 18);
            csrf();
            call("POST", "/auth/signup", Map.of("loginId", login, "password", PASSWORD, "nickname", login.substring(0, 8)), 201);
            csrf();
            call("POST", "/auth/login", Map.of("loginId", login, "password", PASSWORD), 200);
            UUID account = UUID.fromString(call("GET", "/me", null, 200).path("account").path("id").asString());
            csrf();
            return account;
        }
    }

    @Test void adminCanReadSaveAndPreviewWhileStaleAndMalformedWritesFail() throws Exception {
        var admin = new Browser();
        UUID account = admin.signup();
        jdbc.update("UPDATE accounts SET role='ADMIN' WHERE id=?", account);
        jdbc.update("DELETE FROM npc_voice_settings WHERE npc_code='seohyun'");
        var allVoices = admin.call("GET", "/admin/npc/voices", null, 200).path("voices");
        assertThat(allVoices.size()).isEqualTo(6);
        assertThat(NpcVoices.ALL).hasSize(16);
        assertThat(allVoices.propertyNames()).containsExactlyInAnyOrder("seohyun", "yujin", "dohyun", "woojoo", "seoa", "jinuk");
        var voices = allVoices.path("seohyun");
        assertThat(voices.path("revision").asLong()).isZero();
        assertThat(voices.path("customized").asBoolean()).isFalse();
        var save = Map.of("settings", DESIGN, "revision", 0, "reason", "voice tuning");
        assertThat(admin.call("PUT", "/admin/npc/voices/catchball", save, 404).path("code").asString()).isEqualTo("NPC_NOT_FOUND");
        assertThat(admin.call("POST", "/admin/npc/voice-preview", Map.of("code", "catchball", "settings", DESIGN), 404).path("code").asString()).isEqualTo("NPC_NOT_FOUND");
        var saved = admin.call("PUT", "/admin/npc/voices/seohyun", save, 200);
        assertThat(saved.path("revision").asLong()).isEqualTo(1);
        assertThat(saved.path("settings").path("style").asString()).isEqualTo("whisper");
        assertThat(admin.call("PUT", "/admin/npc/voices/seohyun", save, 409).path("code").asString()).isEqualTo("VOICE_SETTINGS_CONFLICT");
        assertThat(admin.call("PUT", "/admin/npc/voices/seohyun", Map.of("settings", Map.of("gender", "female"), "revision", 1, "reason", "voice tuning"), 400).path("code").asString()).isEqualTo("INVALID_VOICE_SETTINGS");
        assertThat(admin.call("PUT", "/admin/npc/voices/seohyun", Map.of("settings", DESIGN, "revision", "1", "reason", "voice tuning"), 400).path("code").asString()).isEqualTo("INVALID_VOICE_SETTINGS");
        var extra = new java.util.HashMap<String, Object>(DESIGN);
        extra.put("unexpected", true);
        assertThat(admin.call("PUT", "/admin/npc/voices/seohyun", Map.of("settings", extra, "revision", 1, "reason", "voice tuning"), 400).path("code").asString()).isEqualTo("INVALID_VOICE_SETTINGS");
        var fractionalSeed = new java.util.HashMap<String, Object>(DESIGN);
        fractionalSeed.put("seed", 1.5);
        assertThat(admin.call("PUT", "/admin/npc/voices/seohyun", Map.of("settings", fractionalSeed, "revision", 1, "reason", "voice tuning"), 400).path("code").asString()).isEqualTo("INVALID_VOICE_SETTINGS");
        when(voice.speak(anyString(), anyString(), anyDouble(), anyDouble(), any())).thenReturn(new byte[]{1,2,3});
        var legacyPreview = admin.send("POST", "/admin/npc/voice-preview", Map.of("code", "catchball", "text", "hello"));
        assertThat(legacyPreview.statusCode()).isEqualTo(200);
        assertThat(legacyPreview.body()).containsExactly(1,2,3);
        var preview = admin.send("POST", "/admin/npc/voice-preview", Map.of("code", "seohyun", "text", "hello", "settings", DESIGN));
        assertThat(preview.statusCode()).isEqualTo(200);
        assertThat(preview.headers().firstValue("Content-Type")).hasValue("audio/wav");
        assertThat(preview.body()).containsExactly(1,2,3);
        assertThat(admin.call("POST", "/admin/npc/voice-preview", Map.of("code", "seohyun", "settings", Map.of("gender", "female")), 400).path("code").asString()).isEqualTo("INVALID_VOICE_SETTINGS");
        assertThat(admin.call("GET", "/admin/npc/voices", null, 200).path("voices").path("seohyun").path("revision").asLong()).isEqualTo(1);
    }

    @Test void anonymousAndNonAdminAreDeniedAndWritesRequireCsrf() throws Exception {
        var anonymous = new Browser();
        assertThat(anonymous.send("GET", "/admin/npc/voices", null).statusCode()).isIn(401, 403);
        var user = new Browser();
        UUID account = user.signup();
        user.call("GET", "/admin/npc/voices", null, 403);
        user.call("PUT", "/admin/npc/voices/seohyun", Map.of("settings", DESIGN, "revision", 0, "reason", "voice tuning"), 403);
        user.call("POST", "/admin/npc/voice-preview", Map.of("code", "seohyun"), 403);
        jdbc.update("UPDATE accounts SET role='ADMIN' WHERE id=?", account);
        user.token = null;
        user.call("PUT", "/admin/npc/voices/seohyun", Map.of("settings", DESIGN, "revision", 0, "reason", "voice tuning"), 403);
        user.call("POST", "/admin/npc/voice-preview", Map.of("code", "seohyun"), 403);
    }
}
