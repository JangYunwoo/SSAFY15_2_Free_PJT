package com.ssafy.seoulisland;

import static org.hamcrest.Matchers.is;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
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
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.support.PostgresInitializer;

import tools.jackson.databind.json.JsonMapper;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
@Transactional
class PropertyApiTest {
    @Autowired MockMvc mvc;
    @Autowired JsonMapper mapper;

    private long player(String nickname, int coins) throws Exception {
        String body = mvc.perform(post("/api/players").contentType(MediaType.APPLICATION_JSON)
                .content("{\"nickname\":\"" + nickname + "\",\"look\":{\"type\":\"human\"}}"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        long id = mapper.readTree(body).get("id").asLong();
        if (coins > 0) mvc.perform(post("/api/players/" + id + "/records")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"gameId\":\"fruit\",\"score\":1,\"coins\":" + coins + "}"))
                .andExpect(status().isOk());
        return id;
    }

    @Test
    void 시작_집은_소급_차감하지_않고_다른_집은_실제_벨로_한번만_구매한다() throws Exception {
        long id = player("집주인", 2000);
        String url = "/api/players/" + id + "/properties";
        mvc.perform(get(url)).andExpect(status().isOk())
                .andExpect(jsonPath("$.owned[0]", is("sunny")))
                .andExpect(jsonPath("$.player.coins", is(2000)));
        mvc.perform(post(url + "/garden/buy")).andExpect(status().isOk())
                .andExpect(jsonPath("$.player.coins", is(100)))
                .andExpect(jsonPath("$.owned[1]", is("garden")));
        mvc.perform(post(url + "/garden/buy")).andExpect(status().isBadRequest());
        mvc.perform(get(url)).andExpect(jsonPath("$.player.coins", is(100)))
                .andExpect(jsonPath("$.owned[1]", is("garden")));
    }

    @Test
    void 가구_구매와_배치는_서버에_저장되고_배치한_가구는_팔_수_없다() throws Exception {
        long id = player("가구주인", 2000);
        String url = "/api/players/" + id + "/properties";
        mvc.perform(post(url + "/furniture/chair_wood/buy")).andExpect(status().isOk())
                .andExpect(jsonPath("$.player.coins", is(1700)))
                .andExpect(jsonPath("$.player.inventory.chair_wood", is(1)));
        mvc.perform(put(url + "/sunny/layout").contentType(MediaType.APPLICATION_JSON)
                .content("{\"items\":[{\"itemId\":\"chair_wood\",\"x\":2,\"z\":3.45,\"rot\":0}]}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.layouts.sunny[0].z", is(3.45)));
        mvc.perform(get(url)).andExpect(jsonPath("$.layouts.sunny[0].itemId", is("chair_wood")));
        mvc.perform(put(url + "/sunny/layout").contentType(MediaType.APPLICATION_JSON)
                .content("{\"items\":[{\"itemId\":\"chair_wood\",\"x\":4.45,\"z\":-3.45,\"rot\":0}]}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.layouts.sunny[0].x", is(4.45)))
                .andExpect(jsonPath("$.layouts.sunny[0].z", is(-3.45)));
        mvc.perform(put(url + "/sunny/layout").contentType(MediaType.APPLICATION_JSON)
                .content("{\"items\":[{\"itemId\":\"chair_wood\",\"x\":-4.45,\"z\":0,\"rot\":0}]}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.layouts.sunny[0].x", is(-4.45)));
        mvc.perform(post("/api/players/" + id + "/items/sell").contentType(MediaType.APPLICATION_JSON)
                .content("{\"itemId\":\"chair_wood\"}"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void 문_앞_겹침과_구매하지_않은_가구는_저장되지_않는다() throws Exception {
        long id = player("배치검증", 0);
        String url = "/api/players/" + id + "/properties/sunny/layout";
        mvc.perform(put(url).contentType(MediaType.APPLICATION_JSON)
                .content("{\"items\":[{\"itemId\":\"chair_wood\",\"x\":0,\"z\":2.9,\"rot\":0}]}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message", is("출입 통로를 막을 수 없어요")));
        mvc.perform(put(url).contentType(MediaType.APPLICATION_JSON)
                .content("{\"items\":[{\"itemId\":\"chair_wood\",\"x\":2,\"z\":0,\"rot\":0}]}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message", is("구매한 개수보다 많이 놓을 수 없어요")));
        mvc.perform(post("/api/players/" + id + "/properties/garden/buy"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message", is("벨이 모자라요")));
        mvc.perform(get("/api/players/" + id + "/properties"))
                .andExpect(jsonPath("$.layouts.sunny.length()", is(0)));
    }
}
