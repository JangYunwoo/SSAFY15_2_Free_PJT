package com.ssafy.seoulisland;

import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.is;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.PostgresInitializer;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
@Transactional
class SeoulIslandApiTest {

    @Autowired
    MockMvc mvc;

    @Autowired
    JsonMapper mapper;

    long login(String name) throws Exception {
        String body = mvc.perform(post("/api/players").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nickname\":\"" + name + "\",\"look\":{\"type\":\"bunny\",\"shirt\":\"#ff8fa3\"}}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        JsonNode node = mapper.readTree(body);
        return node.get("id").asLong();
    }

    void submit(long id, String game, int score, int coins) throws Exception {
        mvc.perform(post("/api/players/" + id + "/records").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"gameId\":\"" + game + "\",\"score\":" + score + ",\"coins\":" + coins + "}"))
                .andExpect(status().isOk());
    }

    @Test
    void 같은_이름으로_다시_들어오면_이어서_한다() throws Exception {
        long first = login("모카");
        long again = login("모카");
        org.assertj.core.api.Assertions.assertThat(again).isEqualTo(first);
        mvc.perform(get("/api/players/" + first))
                .andExpect(jsonPath("$.nickname", is("모카")))
                .andExpect(jsonPath("$.look.type", is("bunny")))
                .andExpect(jsonPath("$.coins", is(0)));
    }

    @Test
    void 결과를_내면_최고기록과_벨이_쌓이고_순위가_나온다() throws Exception {
        long id = login("도토리");
        mvc.perform(post("/api/players/" + id + "/records").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"gameId\":\"fruit\",\"score\":40,\"coins\":40}"))
                .andExpect(jsonPath("$.bestScore", is(40)))
                .andExpect(jsonPath("$.newBest", is(true)))
                .andExpect(jsonPath("$.rank", is(1)))
                .andExpect(jsonPath("$.player.coins", is(40)));
        // 낮은 점수는 최고 기록을 안 바꾸지만 벨은 받음
        mvc.perform(post("/api/players/" + id + "/records").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"gameId\":\"fruit\",\"score\":10,\"coins\":10}"))
                .andExpect(jsonPath("$.bestScore", is(40)))
                .andExpect(jsonPath("$.newBest", is(false)))
                .andExpect(jsonPath("$.player.coins", is(50)))
                .andExpect(jsonPath("$.player.best.fruit", is(40)));
    }

    @Test
    void 랭킹은_점수_높은_순이다() throws Exception {
        submit(login("곰돌"), "homerun", 120, 0);
        submit(login("첨벙"), "homerun", 300, 0);
        submit(login("솜이"), "homerun", 0, 0);
        mvc.perform(get("/api/rankings/homerun"))
                .andExpect(jsonPath("$", hasSize(2)))
                .andExpect(jsonPath("$[0].nickname", is("첨벙")))
                .andExpect(jsonPath("$[0].rank", is(1)))
                .andExpect(jsonPath("$[1].nickname", is("곰돌")));
    }

    @Test
    void 벨이_모자라면_택시를_못_탄다() throws Exception {
        long id = login("부릉");
        mvc.perform(post("/api/players/" + id + "/spend").contentType(MediaType.APPLICATION_JSON).content("{\"amount\":10,\"reason\":\"taxi\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message", is("벨이 모자라요")));
        submit(id, "kart", 30, 30);
        mvc.perform(post("/api/players/" + id + "/spend").contentType(MediaType.APPLICATION_JSON).content("{\"amount\":10,\"reason\":\"taxi\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.coins", is(20)));
    }

    @Test
    void 야경_도장은_처음_한_번만_보상한다() throws Exception {
        long id = login("피융");
        mvc.perform(post("/api/players/" + id + "/stamps/nightView")).andExpect(jsonPath("$.reward", is(50)));
        mvc.perform(post("/api/players/" + id + "/stamps/nightView"))
                .andExpect(jsonPath("$.reward", is(0)))
                .andExpect(jsonPath("$.player.coins", is(50)));
    }

    @Test
    void 도감을_저장한다() throws Exception {
        long id = login("레미");
        mvc.perform(patch("/api/players/" + id).contentType(MediaType.APPLICATION_JSON).content("{\"dex\":{\"붕어\":3}}"))
                .andExpect(jsonPath("$.dex.붕어", is(3)));
    }

    @Test
    void 없는_게임이나_빈_이름은_거절한다() throws Exception {
        long id = login("찰칵");
        mvc.perform(post("/api/players/" + id + "/records").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"gameId\":\"nope\",\"score\":1,\"coins\":1}"))
                .andExpect(status().isBadRequest());
        mvc.perform(post("/api/players").contentType(MediaType.APPLICATION_JSON).content("{\"nickname\":\" \"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message", is("이름을 입력해 주세요")));
    }
}
