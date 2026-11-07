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

/** 스토리 프로필 HTTP 경로 (폰 '내 이야기' 설정 화면이 부르는 그대로). 재회 · 몽실 상담 대화 API 는 2026-11-06 에 없앴다. */
// Value: protects=the phone settings screen reaches the story profile over HTTP with friendly 400s and the removed story dialogs stay gone; fails_when=a path, method, auth guard or error status changes or /story/reunion answers again; why_new=S3 adds /me/story-profile, stage 2 removes /story/*; seam=HTTP; no_claim=-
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

        for (String removed : new String[] {"/api/v1/story/reunion", "/api/v1/story/remi-conversation", "/api/v1/story/realtor-consultation"})
            assertThat(api.send("POST", removed, Map.of("nickname", "콩이"), session).status()).as(removed).isNotEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM player_profiles WHERE player_id=?::uuid", Integer.class, id)).isZero();

        Res first = api.send("PUT", "/api/v1/me/story-profile", Map.of("nickname", "콩이", "memory", "CREEK_FISHING"), session);
        assertThat(first.status()).isEqualTo(200);
        assertThat(first.body()).containsEntry("nickname", "콩이").containsEntry("memory", "CREEK_FISHING").containsEntry("reunionDone", false);
        // 예전 재회 대화를 마친 계정 (내부 칸 reunionDone 은 그대로 읽히고 지울 수 없다)
        jdbc.update("UPDATE player_profiles SET story=story || '{\"reunionDone\":true}'::jsonb WHERE player_id=?::uuid", id);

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
