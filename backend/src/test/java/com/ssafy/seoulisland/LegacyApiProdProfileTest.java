package com.ssafy.seoulisland;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.ApplicationContext;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.player.PlayerController;
import com.ssafy.seoulisland.property.LegacyPropertyController;
import com.ssafy.seoulisland.record.RecordController;
import com.ssafy.seoulisland.shop.ShopController;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;

/**
 * prod 프로필에서는 로그인 없이 id 만으로 벨·기록·소지품을 바꾸던 레거시 데모 API 가 없다.
 *
 * <p>test 프로필 없이 prod 로만 띄우고, 접속 정보 같은 테스트 고정값은 application-test.yml 을 가져와 채운다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "spring.config.import=classpath:application-test.yml")
@ActiveProfiles("prod")
@ContextConfiguration(initializers = PostgresInitializer.class)
class LegacyApiProdProfileTest {

    @LocalServerPort
    int port;

    @Autowired
    ApplicationContext context;

    @Test
    @DisplayName("prod 에는 레거시 컨트롤러가 뜨지 않고 /api/players · /api/games 는 막힌다 (섬 인원 수만 열림)")
    void 레거시_API는_prod에서_닫힌다() {
        assertThat(context.getBeanNamesForType(PlayerController.class)).isEmpty();
        assertThat(context.getBeanNamesForType(RecordController.class)).isEmpty();
        assertThat(context.getBeanNamesForType(ShopController.class)).isEmpty();
        assertThat(context.getBeanNamesForType(LegacyPropertyController.class)).isEmpty();

        ApiClient api = new ApiClient(port);
        Res mint = api.send("POST", "/api/players/1/records", Map.of("gameId", "fruit", "score", 1, "coins", 999999), null);
        assertThat(mint.status()).isEqualTo(401);
        assertThat(api.send("POST", "/api/players", Map.of("nickname", "누구나"), null).status()).isEqualTo(401);
        assertThat(api.send("GET", "/api/games", null, null).status()).isEqualTo(401);
        // 로그인해도 레거시 경로는 열리지 않는다
        String cookie = api.newSession();
        assertThat(api.send("GET", "/api/rankings/fruit", null, cookie).status()).isIn(403, 404);

        assertThat(api.send("GET", "/api/island", null, null).status()).isEqualTo(200);
    }
}
