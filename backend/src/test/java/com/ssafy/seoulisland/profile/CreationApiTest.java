package com.ssafy.seoulisland.profile;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

/**
 * 내가 만든 것 보관함(V68) 확인. 그림 초안 · 총 그림 · 카트 서킷을 브라우저 대신 {@code /api/v1/me/creations} 에 저장한다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class CreationApiTest {

    @Value("${local.server.port}")
    private int port;

    private ApiClient api;

    private ApiClient api() {
        if (api == null) {
            api = new ApiClient(port);
        }
        return api;
    }

    @Test
    @DisplayName("저장한 칸은 다시 읽히고, 같은 칸은 바뀌며, 다른 회원에게는 보이지 않고, 지울 수 있다")
    void 보관_왕복() {
        String me = api().newSession(), other = api().newSession();
        String base = "/api/v1/me/creations/kart-circuit";
        assertThat(api().send("GET", base, null, me).list("items")).isEmpty();

        Res saved = api().send("PUT", base + "/default", Map.of("name", "내 서킷", "data", Map.of("stroke", List.of(List.of(0.1, 0.2)))), me);
        assertThat(saved.status()).isEqualTo(200);
        api().send("PUT", base + "/default", Map.of("name", "고친 서킷", "data", Map.of("stroke", List.of(List.of(0.3, 0.4)))), me);

        List<Object> items = api().send("GET", base, null, me).list("items");
        assertThat(items).hasSize(1);
        @SuppressWarnings("unchecked") Map<String, Object> item = (Map<String, Object>) items.get(0);
        assertThat(item.get("name")).isEqualTo("고친 서킷");
        assertThat(item.get("data").toString()).contains("0.3");
        assertThat(api().send("GET", base, null, other).list("items")).as("회원마다 따로").isEmpty();

        assertThat(api().send("DELETE", base + "/default", null, me).status()).isEqualTo(204);
        assertThat(api().send("GET", base, null, me).list("items")).isEmpty();
    }

    @Test
    @DisplayName("그림 초안은 최근 20개만 남기고 가장 오래 고친 것부터 지운다")
    void 그림_개수_상한() {
        String me = api().newSession();
        for (int i = 0; i < 21; i++) {
            assertThat(api().send("PUT", "/api/v1/me/creations/drawing/d" + i,
                    Map.of("name", "그림" + i, "data", Map.of("kind", "top", "art", "data:image/png;base64,aGk=")), me).status()).isEqualTo(200);
        }
        Res list = api().send("GET", "/api/v1/me/creations/drawing", null, me);
        assertThat(list.list("items")).hasSize(20);
        assertThat(list.list("items").toString()).doesNotContain("slot=d0,").contains("slot=d20");
    }

    @Test
    @DisplayName("모르는 종류 · 잘못된 칸 이름 · 너무 큰 데이터는 400, 로그인 없이는 401")
    void 보관_검사() {
        String me = api().newSession();
        assertThat(api().send("GET", "/api/v1/me/creations/car", null, me).code()).isEqualTo("INVALID_REQUEST");
        assertThat(api().send("PUT", "/api/v1/me/creations/blaster/bad%20slot", Map.of("data", Map.of()), me).status()).isEqualTo(400);
        assertThat(api().send("PUT", "/api/v1/me/creations/blaster/default", Map.of("data", "red"), me).code()).isEqualTo("INVALID_REQUEST");
        assertThat(api().send("PUT", "/api/v1/me/creations/kart-circuit/default",
                Map.of("data", Map.of("blob", "x".repeat(300_000))), me).code()).isEqualTo("INVALID_REQUEST");
        assertThat(api().send("GET", "/api/v1/me/creations/blaster", null, null).status()).isEqualTo(401);
    }
}
