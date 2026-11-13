package com.ssafy.seoulisland.casino.marble;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import com.ssafy.seoulisland.global.error.ApiV1ExceptionHandler;
import com.ssafy.seoulisland.identity.auth.CurrentPlayerArgumentResolver;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.Island;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 두 사람이 실제 컨트롤러 · 인증 해석기 · 같은 서비스로 방을 만들고 한 라운드를 고른다 (화면이 읽는 JSON 모양 확인) */
class MarbleControllerTest {
    static final String ROOT = "/api/v1/casino/marble";
    final Island island = mock(Island.class);
    final MarbleService service = new MarbleService(island);
    final JsonMapper mapper = JsonMapper.builder().build();
    final MockMvc mvc = MockMvcBuilders.standaloneSetup(new MarbleController(service))
            .setCustomArgumentResolvers(new CurrentPlayerArgumentResolver()).setControllerAdvice(new ApiV1ExceptionHandler()).build();

    PlayerPrincipal player(String name) {
        var p = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), name);
        when(island.atPokerCasino(p.accountId())).thenReturn(true);
        return p;
    }
    ResultActions request(PlayerPrincipal p, MockHttpServletRequestBuilder req) throws Exception {
        SecurityContextHolder.getContext().setAuthentication(UsernamePasswordAuthenticationToken.authenticated(p, null, List.of()));
        try { return mvc.perform(req.contentType(MediaType.APPLICATION_JSON)); } finally { SecurityContextHolder.clearContext(); }
    }
    JsonNode body(ResultActions result) throws Exception {
        return mapper.readTree(result.andExpect(status().isOk()).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8));
    }

    @Test void twoCallersCreateReadyStartAndChooseOverHttp() throws Exception {
        var host = player("방장"); var guest = player("손님");
        var list = body(request(host, get(ROOT + "/rooms")));
        assertThat(list.path("config").path("maxRounds").asInt()).isEqualTo(30);
        assertThat(list.path("config").path("rollMs").asLong()).isEqualTo(MarbleRules.ROLL_MS);

        request(host, post(ROOT + "/rooms").content("{\"rounds\":99}")).andExpect(status().isConflict()); // 잘못된 설정
        var room = body(request(host, post(ROOT + "/rooms").content("{\"name\":\"우리 방\",\"capacity\":2,\"rounds\":5,\"stake\":1000,\"look\":{\"type\":\"human\",\"shirt\":\"#fff\"}}")));
        String id = room.path("id").asText(), actions = ROOT + "/rooms/" + id + "/actions";
        assertThat(room.path("phase").asText()).isEqualTo("waiting");
        assertThat(room.path("currency").asText()).isEqualTo("COIN");
        assertThat(room.path("seats").get(0).path("look").path("type").asText()).isEqualTo("human");
        assertThat(room.path("estimateSeconds").asLong()).isEqualTo(75);

        body(request(guest, post(ROOT + "/rooms/" + id + "/join").content("{}")));
        request(host, post(actions).content("{\"kind\":\"start\",\"settingsVersion\":1}")).andExpect(status().isConflict()); // 아직 준비 안 됨
        body(request(guest, post(actions).content("{\"kind\":\"ready\",\"settingsVersion\":1,\"on\":true}")));
        var started = body(request(host, post(actions).content("{\"kind\":\"start\",\"settingsVersion\":1}")));
        assertThat(started.path("phase").asText()).isEqualTo("playing");
        JsonNode game = started.path("game");
        assertThat(game.path("board").size()).isEqualTo(16);
        assertThat(game.path("players").size()).isEqualTo(2);
        assertThat(game.path("players").get(0).path("dice").size()).isEqualTo(3);
        assertThat(game.path("offer").path("kind").asText()).isIn("buy", "none");
        assertThat(game.path("phase").asText()).isEqualTo("roll");

        var r = service.rooms.values().iterator().next();
        r.game.deadline = 0; // 주사위 연출 시간이 지난 것으로
        JsonNode mine = body(request(host, get(ROOT + "/rooms/" + id))).path("game");
        if (mine.path("needsChoice").asBoolean()) {
            request(host, post(actions).content("{\"kind\":\"choose\",\"round\":99,\"choice\":\"buy\"}")).andExpect(status().isConflict()); // 다른 라운드
            var chosen = body(request(host, post(actions).content("{\"kind\":\"choose\",\"round\":1,\"choice\":\"buy\"}"))).path("game");
            assertThat(chosen.path("choice").asText()).isEqualTo("buy");
        }
        request(host, post(ROOT + "/rooms/" + id + "/leave")).andExpect(status().isConflict()); // 경기 중에는 나갈 수 없음
        assertThat(body(request(guest, get(ROOT + "/me"))).path("id").asText()).isEqualTo(id); // 다시 열면 같은 경기
    }

    @Test void acceptsChipRoomsAndRejectsUnknownCurrency() throws Exception {
        var host = player("방장");
        request(host, post(ROOT + "/rooms").content("{\"currency\":\"INVALID\"}")).andExpect(status().isBadRequest());
        var room = body(request(host, post(ROOT + "/rooms").content("{\"currency\":\"LOUNGE_CHIP\"}")));
        assertThat(room.path("currency").asText()).isEqualTo("LOUNGE_CHIP");
        assertThat(body(request(host, get(ROOT + "/rooms"))).path("items").get(0).path("currency").asText()).isEqualTo("LOUNGE_CHIP");
    }
}
