package com.ssafy.seoulisland.story;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.LinkedHashMap;
import java.util.Map;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

/** 스토리 프로필 · 재회 HTTP 경로 (설정 화면 · 재회 대화가 부르는 그대로) */
// Value: protects=the settings screen and reunion dialog reach the story profile over HTTP with friendly 400s; fails_when=a path, method, auth guard or error status changes; why_new=S3 adds /me/story-profile and /story/reunion; seam=HTTP; no_claim=step transitions (StoryReunionPostgresTest)
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class StoryProfileApiTest {
    @Value("${local.server.port}") int port;
    @Autowired JdbcTemplate jdbc;

    @Test
    void storyProfileRoundTripOverHttp() {
        ApiClient api = new ApiClient(port);
        assertThat(api.send("GET", "/api/v1/me/story-profile", null, null).status()).isEqualTo(401);
        String session = api.newSession();
        String id = (String) api.send("GET", "/api/v1/me", null, session).child("player").get("id");

        Res empty = api.send("GET", "/api/v1/me/story-profile", null, session);
        assertThat(empty.status()).isEqualTo(200);
        assertThat(empty.body()).containsEntry("reunionDone", false).doesNotContainKey("nickname");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM player_profiles WHERE player_id=?::uuid", Integer.class, id)).isZero();

        Res reunion = api.send("POST", "/api/v1/story/reunion", Map.of("nickname", "콩이", "memoryChoice", "CREEK_FISHING"), session);
        assertThat(reunion.status()).isEqualTo(200);
        assertThat(reunion.child("profile")).containsEntry("nickname", "콩이").containsEntry("memory", "CREEK_FISHING").containsEntry("reunionDone", true);
        assertThat(reunion.child("mainStory")).containsKey("currentStep");

        Res consultation = api.send("POST", "/api/v1/story/realtor-consultation", Map.of("reasonChoice", "FRESH_START"), session);
        assertThat(consultation.status()).isEqualTo(200);
        assertThat(consultation.child("profile")).containsEntry("reason", "새 출발");
        assertThat(consultation.child("mainStory")).containsKey("currentStep");

        Res put = api.send("PUT", "/api/v1/me/story-profile", Map.of("food", "엄마 집밥", "nickname", "콩콩"), session);
        assertThat(put.status()).isEqualTo(200);
        assertThat(put.body()).containsEntry("food", "엄마 집밥").containsEntry("nickname", "콩콩").containsEntry("memory", "CREEK_FISHING");

        Res pii = api.send("PUT", "/api/v1/me/story-profile", Map.of("food", "kim@example.com"), session);
        assertThat(pii.status()).isEqualTo(400);
        assertThat(pii.body().get("message").toString()).contains("개인정보");

        Map<String, Object> clear = new LinkedHashMap<>();
        clear.put("food", null);
        assertThat(api.send("PUT", "/api/v1/me/story-profile", clear, session).body()).doesNotContainKey("food");

        Res deleted = api.send("DELETE", "/api/v1/me/story-profile/memory", null, session);
        assertThat(deleted.status()).isEqualTo(200);
        assertThat(deleted.body()).doesNotContainKey("memory").containsEntry("nickname", "콩콩").containsEntry("reunionDone", true);
        assertThat(api.send("DELETE", "/api/v1/me/story-profile/reunionDone", null, session).status()).isEqualTo(400);
    }
}
