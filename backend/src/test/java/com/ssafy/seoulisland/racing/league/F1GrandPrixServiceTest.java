package com.ssafy.seoulisland.racing.league;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

class F1GrandPrixServiceTest {
    private final JsonMapper json = JsonMapper.builder().build();

    private JsonNode season(String patch) {
        String base = "\"version\":1,\"carId\":\"f1-ferrari\",\"driver\":0,\"laps\":3,\"quali\":false";
        return json.readTree("{" + base + "," + patch + "}");
    }

    @Test
    void acceptsSeasonState() {
        assertThatCode(() -> F1GrandPrixService.checkSeason(season(
                "\"round\":2,\"drivers\":{\"LEC\":43},\"teams\":{\"f1-ferrari\":61},\"info\":{\"LEC\":{\"team\":\"f1-ferrari\",\"color\":1}},\"mine\":[1,2]")))
                .doesNotThrowAnyException();
    }

    @Test
    void rejectsOutOfRangeOrWrongShape() {
        assertThatThrownBy(() -> F1GrandPrixService.checkSeason(season("\"round\":99,\"drivers\":{},\"teams\":{},\"info\":{},\"mine\":[]")))
                .isInstanceOf(RacingLeagueException.class);
        // 라운드보다 많은 결과 · 말이 안 되는 점수
        assertThatThrownBy(() -> F1GrandPrixService.checkSeason(season("\"round\":1,\"drivers\":{},\"teams\":{},\"info\":{},\"mine\":[1,1]")))
                .isInstanceOf(RacingLeagueException.class);
        assertThatThrownBy(() -> F1GrandPrixService.checkSeason(season("\"round\":1,\"drivers\":{\"LEC\":99999},\"teams\":{},\"info\":{},\"mine\":[1]")))
                .isInstanceOf(RacingLeagueException.class);
        assertThatThrownBy(() -> F1GrandPrixService.checkSeason(json.readTree("[1,2]"))).isInstanceOf(RacingLeagueException.class);
    }
}
