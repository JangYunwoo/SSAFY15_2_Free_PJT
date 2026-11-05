package com.ssafy.seoulisland.casino.lounge;

import static org.assertj.core.api.Assertions.*;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;
import tools.jackson.databind.json.JsonMapper;

class LoungeControllerTest {
    @Test void fractional_or_string_chips_cannot_be_coerced_into_integer_bets() {
        var json=JsonMapper.builder().build();
        for(String value:java.util.List.of("0","-10","10.5","100.9","\"100\"","null","99999999999999999999999")) {
            var body=json.readTree("{\"game\":\"sicbo\",\"bets\":[{\"target\":\"small\",\"amount\":"+value+"}]}");
            assertThatThrownBy(()->LoungeController.startRequest(body)).isInstanceOf(ApiProblem.class);
        }
        assertThat(LoungeController.startRequest(json.readTree("{\"game\":\"sicbo\",\"bets\":[{\"target\":\"small\",\"amount\":100}]}" )).bets())
                .containsExactly(new LoungeRules.Bet("small",100));
        for(int value:java.util.List.of(10,50)) {
            assertThat(LoungeController.startRequest(json.readTree("{\"game\":\"sicbo\",\"bets\":[{\"target\":\"small\",\"amount\":"+value+"}]}" )).bets())
                    .containsExactly(new LoungeRules.Bet("small",value));
        }
        assertThatThrownBy(()->LoungeController.actionRequest(json.readTree("{\"action\":\"HIT\",\"expectedVersion\":1.9}"))).isInstanceOf(ApiProblem.class);
        assertThat(LoungeController.actionRequest(json.readTree("{\"action\":\"HIT\",\"expectedVersion\":1}")).expectedVersion()).isEqualTo(1);
    }
    @Test void stale_owner_is_rejected_before_mutating_another_wallet() {
        var me=new PlayerPrincipal(UUID.randomUUID(),UUID.randomUUID(),"라운지");
        assertThatCode(()->LoungeController.requireSession(me,null)).doesNotThrowAnyException();
        assertThatCode(()->LoungeController.requireSession(me,me.playerId().toString())).doesNotThrowAnyException();
        assertThatThrownBy(()->LoungeController.requireSession(me,UUID.randomUUID().toString()))
                .isInstanceOf(ApiProblem.class).hasMessageContaining("로그인 계정");
        assertThatThrownBy(()->LoungeController.requireSession(me,"invalid"))
                .isInstanceOf(ApiProblem.class);
    }
}
