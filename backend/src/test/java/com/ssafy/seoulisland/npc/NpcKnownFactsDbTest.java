package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.PostgresInitializer;

/** npc_known_facts 를 실제 PostgreSQL 로 (설계 14-2 10단계): 같은 사실은 한 번 · 회원 · 주민마다 따로 · GET /npcs/notebook 에 채워짐 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "app.npc.enabled=true",
        "app.npc.ollama-url=http://127.0.0.1:9",
        "app.npc.timeout=2s"})
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class NpcKnownFactsDbTest {

    @Autowired
    NpcKnownFacts facts;

    @org.springframework.boot.test.web.server.LocalServerPort
    int port;

    @Test
    @DisplayName("같은 사실은 한 번만 (새로 안 것만 돌려줌) · 회원마다 따로 · 수첩 API: 손님 401 · 16명 카드 · 들은 칸만 text")
    @SuppressWarnings("unchecked")
    void notebookInDb() {
        ApiClient api = new ApiClient(port);
        assertThat(api.send("GET", "/api/v1/npcs/notebook", null, null).code()).isEqualTo("AUTH_REQUIRED");
        String cookie = api.newSession(), other = api.newSession();
        UUID me = UUID.fromString((String) api.send("GET", "/api/v1/me", null, cookie).child("player").get("id"));
        UUID them = UUID.fromString((String) api.send("GET", "/api/v1/me", null, other).child("player").get("id"));

        assertThat(facts.learn(me, "kart", List.of("kart.age", "kart.fear"))).containsExactly("kart.age", "kart.fear");
        assertThat(facts.learn(me, "kart", List.of("kart.age", "kart.like"))).containsExactly("kart.like");
        assertThat(facts.known(me)).isEqualTo(Map.of("kart", Set.of("kart.age", "kart.fear", "kart.like")));
        assertThat(facts.known(them)).isEmpty();

        var res = api.send("GET", "/api/v1/npcs/notebook", null, cookie);
        assertThat(res.status()).isEqualTo(200);
        List<Map<String, Object>> residents = (List<Map<String, Object>>) (Object) res.list("residents");
        assertThat(residents).hasSize(NpcNotes.NPCS.size());
        Map<String, Object> kart = residents.stream().filter(r -> "kart".equals(r.get("code"))).findFirst().orElseThrow();
        List<Map<String, Object>> cells = (List<Map<String, Object>>) kart.get("facts");
        assertThat(cells.stream().filter(c -> Boolean.TRUE.equals(c.get("known"))).map(c -> c.get("id")))
                .containsExactlyInAnyOrder("kart.age", "kart.fear", "kart.like");
        assertThat(cells).filteredOn(c -> "kart.age".equals(c.get("id"))).singleElement()
                .satisfies(c -> assertThat(c).containsEntry("text", NpcKnown.of("kart").get(1).text()));
        assertThat(cells).filteredOn(c -> !Boolean.TRUE.equals(c.get("known"))).allSatisfy(c -> assertThat(c).doesNotContainKey("text"));
    }
}
