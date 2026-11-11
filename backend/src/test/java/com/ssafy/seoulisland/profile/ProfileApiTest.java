package com.ssafy.seoulisland.profile;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.DisplayName;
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

/**
 * 회원 게임 저장 데이터를 서버로 옮긴 것(V11) 확인.
 *
 * <p>브라우저 localStorage 대신 {@code /api/v1/me/profile} 에 저장한다. 보낸 키만 통째로 바뀌고,
 * 모양이 틀리면 아무것도 저장하지 않는다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class ProfileApiTest {

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private JdbcTemplate jdbc;

    private ApiClient api;

    private ApiClient api() {
        if (api == null) {
            api = new ApiClient(port);
        }
        return api;
    }

    @Test
    @DisplayName("저장한 적이 없으면 기본값을 주고, 저장한 키만 바뀌며, 위치는 null 로 지울 수 있다")
    void 저장_데이터_왕복() {
        Player me = newPlayer();

        Res empty = api().send("GET", "/api/v1/me/profile", null, me.session());
        assertThat(empty.status()).isEqualTo(200);
        assertThat(empty.body().get("look")).isNull();
        assertThat(empty.child("best")).isEmpty();
        assertThat(empty.child("dex")).isEmpty();
        assertThat(empty.list("house")).isEmpty();
        assertThat(empty.child("settings")).isEmpty();
        assertThat(empty.body().get("position")).isNull();
        assertThat(count("SELECT count(*) FROM player_profiles WHERE player_id=?::uuid", me.id()))
                .as("읽기만으로는 행을 만들지 않는다").isZero();

        Map<String, Object> patch = new LinkedHashMap<>();
        patch.put("look", Map.of("hair", 3, "color", "#ff0000"));
        patch.put("best", Map.of("fruit", 120));
        patch.put("house", List.of(Map.of("id", "bearchair", "x", 1)));
        patch.put("position", Map.of("x", 12.5, "z", -3, "ry", 1.57));
        Res saved = api().send("PATCH", "/api/v1/me/profile", patch, me.session());
        assertThat(saved.status()).isEqualTo(200);
        assertThat(saved.child("look").get("hair")).isEqualTo(3);

        // 일부 키만 다시 보낸다 → 나머지는 그대로
        Res partial = api().send("PATCH", "/api/v1/me/profile",
                Map.of("dex", Map.of("apple", true), "best", Map.of("taxi", 7)), me.session());
        assertThat(partial.status()).isEqualTo(200);

        Res loaded = api().send("GET", "/api/v1/me/profile", null, me.session());
        assertThat(loaded.child("look").get("color")).isEqualTo("#ff0000");
        assertThat(loaded.child("best")).as("키 단위 교체, 깊은 병합 없음").containsOnlyKeys("taxi");
        assertThat(loaded.child("dex").get("apple")).isEqualTo(true);
        assertThat(loaded.list("house")).hasSize(1);
        Map<String, Object> position = loaded.child("position");
        assertThat(((Number) position.get("x")).doubleValue()).isEqualTo(12.5);
        assertThat(((Number) position.get("z")).doubleValue()).isEqualTo(-3.0);
        assertThat(((Number) position.get("ry")).doubleValue()).isEqualTo(1.57);

        Map<String, Object> clear = new LinkedHashMap<>();
        clear.put("position", null);
        clear.put("look", null);
        Res cleared = api().send("PATCH", "/api/v1/me/profile", clear, me.session());
        assertThat(cleared.body().get("position")).isNull();
        assertThat(cleared.body().get("look")).isNull();
        assertThat(cleared.child("dex").get("apple")).isEqualTo(true);
    }

    @Test
    @DisplayName("저장 데이터 모양이 틀리면 400 이고 아무것도 바뀌지 않는다")
    void 저장_데이터_검사() {
        Player me = newPlayer();

        assertThat(patch(me, Map.of("best", List.of(1, 2))).code()).isEqualTo("INVALID_REQUEST");
        assertThat(patch(me, Map.of("house", Map.of())).code()).isEqualTo("INVALID_REQUEST");
        assertThat(patch(me, Map.of("look", "red")).code()).isEqualTo("INVALID_REQUEST");
        assertThat(patch(me, Map.of("position", Map.of("x", 1, "z", "a", "ry", 0))).code())
                .isEqualTo("INVALID_REQUEST");
        assertThat(patch(me, Map.of("position", Map.of("x", 1, "z", 2))).code()).isEqualTo("INVALID_REQUEST");
        assertThat(patch(me, Map.of("settings", Map.of("blob", "x".repeat(70_000)))).code())
                .isEqualTo("INVALID_REQUEST");
        // 한 키라도 틀리면 다른 키도 저장하지 않는다
        Res mixed = patch(me, Map.of("dex", Map.of("a", 1), "house", "nope"));
        assertThat(mixed.status()).isEqualTo(400);

        assertThat(api().send("GET", "/api/v1/me/profile", null, me.session()).child("dex")).isEmpty();
        assertThat(api().send("GET", "/api/v1/me/profile", null, null).status()).isEqualTo(401);
    }

    @Test
    void 비정상_프로필_최고점은_조회에서_제외하고_서버_정상_기록을_복원한다() {
        Player me = newPlayer();
        jdbc.update("INSERT INTO player_profiles(player_id,best_scores) VALUES (?::uuid,?::jsonb)",
                me.id(), "{\"homerun\":10000,\"taxi\":7}");
        for (int score : new int[] {650,10000}) {
            jdbc.update("INSERT INTO minigame_runs(id,player_id,game_id,seed,started_at,status,submitted_at,score) VALUES (?::uuid,?::uuid,'homerun',1,now()-interval '1 minute','ACCEPTED',now(),?)",
                    java.util.UUID.randomUUID().toString(), me.id(), score);
        }
        var best = api().send("GET", "/api/v1/me/profile", null, me.session()).child("best");
        assertThat(best.get("homerun")).isEqualTo(650);
        assertThat(best.get("taxi")).isEqualTo(7);
        assertThat(jdbc.queryForObject("SELECT best_scores->>'homerun' FROM player_profiles WHERE player_id=?::uuid",String.class,me.id())).isEqualTo("10000");
    }

    @Test
    void 프로필_저장으로도_게임_상한을_넘기거나_정수가_아닌_최고점은_넣을_수_없다() {
        Player me = newPlayer();
        assertThat(patch(me, Map.of("best",Map.of("homerun",750))).status()).isEqualTo(200);
        for (Object score : List.of(751,10000,-1,1.5,"잘못된 점수",Long.MAX_VALUE)) {
            assertThat(patch(me, Map.of("best",Map.of("homerun",score),"dex",Map.of("bad",true))).status()).isEqualTo(400);
        }
        var profile = api().send("GET", "/api/v1/me/profile", null, me.session());
        assertThat(profile.child("best").get("homerun")).isEqualTo(750);
        assertThat(profile.child("dex")).doesNotContainKey("bad");
    }

    // --- 도우미 -----------------------------------------------------------------------

    private record Player(String session, String id) {
    }

    private Player newPlayer() {
        String session = api().newSession();
        Res me = api().send("GET", "/api/v1/me", null, session);
        return new Player(session, (String) me.child("player").get("id"));
    }

    private Res patch(Player player, Map<String, Object> body) {
        return api().send("PATCH", "/api/v1/me/profile", body, player.session());
    }

    private int count(String sql, Object... args) {
        return jdbc.queryForObject(sql, Integer.class, args);
    }
}
