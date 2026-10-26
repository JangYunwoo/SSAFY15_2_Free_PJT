package com.ssafy.seoulisland;

import static org.hamcrest.Matchers.is;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.player.PlayerRepository;
import com.ssafy.seoulisland.support.PostgresInitializer;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.annotation.Transactional;

import tools.jackson.databind.json.JsonMapper;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
@Transactional
class ShopApiTest {

    @Autowired
    MockMvc mvc;

    @Autowired
    JsonMapper mapper;

    @Autowired
    PlayerRepository players;

    ResultActions postJson(String url, String body) throws Exception {
        return mvc.perform(post(url).contentType(MediaType.APPLICATION_JSON).content(body));
    }

    /** 주민 등록 + 벨 넣기 (미니게임 기록은 이제 서버가 점수로 벨을 정한다 — S9) */
    long rich(String name, int coins) throws Exception {
        String body = postJson("/api/players", "{\"nickname\":\"" + name + "\",\"look\":{\"type\":\"human\",\"top\":\"jacket_brown\",\"hair\":\"#6b4226\",\"hairStyle\":\"short\"}}")
                .andReturn().getResponse().getContentAsString();
        long id = mapper.readTree(body).get("id").asLong();
        if (coins > 0) {
            players.findById(id).orElseThrow().earn(coins);
        }
        return id;
    }

    @Test
    void 처음_모습엔_산_적_없는_옷을_입을_수_없다() throws Exception {
        long id = rich("새내기", 0);
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get("/api/players/" + id))
                .andExpect(jsonPath("$.look.top", is("tee")));
    }

    @Test
    void 옷을_사고_입고_팔기() throws Exception {
        long id = rich("멋쟁이", 1000);
        postJson("/api/players/" + id + "/items/buy", "{\"itemId\":\"hoodie_yellow\"}")
                .andExpect(jsonPath("$.coins", is(580)))
                .andExpect(jsonPath("$.inventory.hoodie_yellow", is(1)));
        postJson("/api/players/" + id + "/look", "{\"service\":\"wear\",\"look\":{\"top\":\"hoodie_yellow\"}}")
                .andExpect(jsonPath("$.look.top", is("hoodie_yellow")));
        // 입고 있는 옷은 못 팖
        postJson("/api/players/" + id + "/items/sell", "{\"itemId\":\"hoodie_yellow\"}")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message", is("입고 있는 옷은 팔 수 없어요")));
        postJson("/api/players/" + id + "/look", "{\"service\":\"wear\",\"look\":{\"top\":\"tee\"}}").andExpect(status().isOk());
        // 반값에 팖
        postJson("/api/players/" + id + "/items/sell", "{\"itemId\":\"hoodie_yellow\"}")
                .andExpect(jsonPath("$.coins", is(790)));
    }

    @Test
    void 벨이_모자라거나_안_가진_옷은_안된다() throws Exception {
        long id = rich("가난이", 100);
        postJson("/api/players/" + id + "/items/buy", "{\"itemId\":\"piano\"}")
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.message", is("벨이 모자라요")));
        postJson("/api/players/" + id + "/look", "{\"service\":\"wear\",\"look\":{\"top\":\"dress_pink\"}}")
                .andExpect(status().isBadRequest());
    }

    @Test
    void 성형외과는_바뀔_때만_돈을_받는다() throws Exception {
        long id = rich("예쁜이", 1000);
        postJson("/api/players/" + id + "/look", "{\"service\":\"clinic\",\"look\":{\"eyes\":\"round\",\"mouth\":\"cat\"}}")
                .andExpect(jsonPath("$.coins", is(700)))
                .andExpect(jsonPath("$.look.eyes", is("round")));
        postJson("/api/players/" + id + "/look", "{\"service\":\"clinic\",\"look\":{\"eyes\":\"round\",\"mouth\":\"cat\"}}")
                .andExpect(jsonPath("$.coins", is(700)));
    }

    @Test
    void 미용실은_모양과_색을_따로_받는다() throws Exception {
        long id = rich("머리장인", 1000);
        postJson("/api/players/" + id + "/look", "{\"service\":\"salon\",\"look\":{\"hairStyle\":\"ponytail\",\"hair\":\"#ff9fb8\"}}")
                .andExpect(jsonPath("$.coins", is(770)))
                .andExpect(jsonPath("$.look.hairStyle", is("ponytail")));
        postJson("/api/players/" + id + "/look", "{\"service\":\"salon\",\"look\":{\"hairStyle\":\"ponytail\",\"hair\":\"#7bc8f6\"}}")
                .andExpect(jsonPath("$.coins", is(690)));
    }

    @Test
    void 가진_가구만_방_안에_놓을_수_있다() throws Exception {
        long id = rich("집순이", 2000);
        postJson("/api/players/" + id + "/items/buy", "{\"itemId\":\"chair_wood\",\"count\":2}").andExpect(jsonPath("$.inventory.chair_wood", is(2)));
        mvc.perform(put("/api/players/" + id + "/house").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"items\":[{\"itemId\":\"chair_wood\",\"x\":1,\"z\":0,\"rot\":1},{\"itemId\":\"chair_wood\",\"x\":-1,\"z\":0,\"rot\":5}]}"))
                .andExpect(jsonPath("$.house[1].rot", is(1)));
        mvc.perform(put("/api/players/" + id + "/house").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"items\":[{\"itemId\":\"chair_wood\",\"x\":1,\"z\":0,\"rot\":0},{\"itemId\":\"chair_wood\",\"x\":2,\"z\":0,\"rot\":0},{\"itemId\":\"chair_wood\",\"x\":3,\"z\":0,\"rot\":0}]}"))
                .andExpect(status().isBadRequest());
        mvc.perform(put("/api/players/" + id + "/house").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"items\":[{\"itemId\":\"chair_wood\",\"x\":9,\"z\":0,\"rot\":0}]}"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.message", is("방 밖에는 놓을 수 없어요")));
        // 놓인 가구는 못 팖 (2개 다 놓여 있음)
        postJson("/api/players/" + id + "/items/sell", "{\"itemId\":\"chair_wood\"}").andExpect(status().isBadRequest());
    }
}
