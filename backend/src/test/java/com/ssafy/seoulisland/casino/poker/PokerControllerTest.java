package com.ssafy.seoulisland.casino.poker;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.web.servlet.*;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import com.ssafy.seoulisland.identity.auth.*;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.global.error.ApiV1ExceptionHandler;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Two independent authenticated callers use the real controller, resolver and shared game service. */
class PokerControllerTest {
    final Island island=mock(Island.class);
    final PokerService service=new PokerService(island);
    final JsonMapper mapper=JsonMapper.builder().build();
    final MockMvc mvc=MockMvcBuilders.standaloneSetup(new PokerController(service))
        .setCustomArgumentResolvers(new CurrentPlayerArgumentResolver()).setControllerAdvice(new ApiV1ExceptionHandler()).build();
    PlayerPrincipal player(){var p=new PlayerPrincipal(UUID.randomUUID(),UUID.randomUUID(),"주민");when(island.atPokerCasino(p.accountId())).thenReturn(true);return p;}
    ResultActions request(PlayerPrincipal p,org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder req) throws Exception {
        if(p!=null)SecurityContextHolder.getContext().setAuthentication(UsernamePasswordAuthenticationToken.authenticated(p,null,List.of()));
        try{return mvc.perform(req);}finally{SecurityContextHolder.clearContext();}
    }
    JsonNode body(ResultActions result) throws Exception {return mapper.readTree(result.andExpect(status().isOk()).andReturn().getResponse().getContentAsString(java.nio.charset.StandardCharsets.UTF_8));}
    @Test void chatReachesOnlyRoomMembersAndStopsAfterLeaving() throws Exception {
        var a=player();var b=player();var outsider=player();String root="/api/v1/casino/poker";
        var created=body(request(a,post(root+"/rooms").contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"첫 방\"}")));
        String roomId=created.path("id").asText(),path=root+"/rooms/"+roomId;
        var joined=body(request(b,post(path+"/join")));
        long revision=joined.path("revision").asLong();
        request(outsider,post(path+"/chat").contentType(MediaType.APPLICATION_JSON).content("{\"text\":\"침입\"}"))
            .andExpect(status().isConflict());
        body(request(a,post(path+"/chat").contentType(MediaType.APPLICATION_JSON).content("{\"text\":\"안녕\"}")));
        var visible=body(request(b,get(path)));
        assertThat(visible.path("chat").size()).isEqualTo(1);
        assertThat(visible.path("chat").get(0).path("text").asText()).isEqualTo("안녕");
        assertThat(visible.path("revision").asLong()).isEqualTo(revision);
        request(b,post(path+"/leave")).andExpect(status().isOk());
        request(b,post(path+"/chat").contentType(MediaType.APPLICATION_JSON).content("{\"text\":\"다시\"}"))
            .andExpect(status().isConflict());
    }
    @Test void retiredSinglePlayerRequestIsRejectedAndNormalCreationUsesRoomSettings() throws Exception {
        var a=player();String root="/api/v1/casino/poker";
        request(a,post(root+"/rooms").contentType(MediaType.APPLICATION_JSON).content("{\"solo\":true}"))
            .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("POKER_INVALID_ACTION"));
        assertThat(body(request(a,get(root+"/rooms"))).path("items").size()).isZero();
        var room=body(request(a,post(root+"/rooms").contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"친구방\",\"rounds\":5,\"buyIn\":500}")));
        assertThat(room.path("solo").asBoolean()).isFalse();assertThat(room.path("rounds").asInt()).isEqualTo(5);assertThat(room.path("buyIn").asInt()).isEqualTo(500);
        assertThat(room.path("players").size()).isEqualTo(1);assertThat(room.path("phase").asText()).isEqualTo("waiting");
    }
    @Test void onlyHostCanScheduleValidSettingsAndEveryoneSeesThem() throws Exception {
        var host=player();var guest=player();var watcher=player();String root="/api/v1/casino/poker";
        var created=body(request(host,post(root+"/rooms").contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"기존\",\"rounds\":3,\"buyIn\":200}")));
        String path=root+"/rooms/"+created.path("id").asText();body(request(guest,post(path+"/join")));body(request(watcher,post(path+"/spectate")));
        String payload="{\"name\":\"다음\",\"rounds\":5,\"buyIn\":500}";
        request(guest,post(path+"/settings").contentType(MediaType.APPLICATION_JSON).content(payload)).andExpect(status().isConflict());
        request(watcher,post(path+"/settings").contentType(MediaType.APPLICATION_JSON).content(payload)).andExpect(status().isConflict());
        request(host,post(path+"/settings").contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"오류\",\"rounds\":2,\"buyIn\":500}")).andExpect(status().isConflict());
        var changed=body(request(host,post(path+"/settings").contentType(MediaType.APPLICATION_JSON).content(payload)));
        assertThat(changed.path("name").asText()).isEqualTo("기존");assertThat(changed.path("buyIn").asInt()).isEqualTo(200);
        assertThat(body(request(guest,get(path))).path("nextSettings").path("buyIn").asInt()).isEqualTo(500);
        assertThat(body(request(watcher,get(path))).path("nextSettings").path("rounds").asInt()).isEqualTo(5);
    }
    @Test void twoAccountsShareBoardButOnlyOwnHoleCardsAndServerTurnAcceptsActions() throws Exception {
        var a=player();var b=player();String root="/api/v1/casino/poker";
        request(null,get(root+"/rooms")).andExpect(status().isUnauthorized());
        var created=body(request(a,post(root+"/rooms").contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"둘이 하는 포커\"}")));
        String path=root+"/rooms/"+created.path("id").asText();
        var joined=body(request(b,post(path+"/join")));
        request(b,post(path+"/actions").contentType(MediaType.APPLICATION_JSON).content("{\"revision\":"+joined.path("revision").asLong()+",\"kind\":\"start\"}")).andExpect(status().isConflict());
        var started=body(request(a,post(path+"/actions").contentType(MediaType.APPLICATION_JSON).content("{\"revision\":"+joined.path("revision").asLong()+",\"kind\":\"start\"}")));
        var other=body(request(b,get(path)));
        assertThat(started.path("board")).isEqualTo(other.path("board"));assertThat(started.path("turn")).isEqualTo(other.path("turn"));
        assertThat(started.path("players").get(0).path("cards").size()).isEqualTo(2);assertThat(started.path("players").get(1).path("cards").size()).isZero();
        assertThat(other.path("players").get(0).path("cards").size()).isZero();assertThat(other.path("players").get(1).path("cards").size()).isEqualTo(2);
        assertThat(started.path("myHand").path("cards")).isEqualTo(started.path("players").get(0).path("cards"));
        assertThat(other.path("myHand").path("cards")).isEqualTo(other.path("players").get(1).path("cards"));
        assertThat(started.path("myHand").path("complete").asBoolean()).isFalse();
        for(JsonNode p:started.path("players"))assertThat(p.path("showdownHand").isNull()).isTrue();
        long rev=started.path("revision").asLong();String action="{\"revision\":"+rev+",\"kind\":\"call\",\"playerId\":\""+b.playerId()+"\"}";
        var called=body(request(a,post(path+"/actions").contentType(MediaType.APPLICATION_JSON).content(action)));
        assertThat(called.path("turn").asText()).isEqualTo(b.playerId().toString());assertThat(called.path("pot").asInt()).isEqualTo(4);
        request(a,post(path+"/actions").contentType(MediaType.APPLICATION_JSON).content(action)).andExpect(status().isConflict());
        var flop=body(request(b,post(path+"/actions").contentType(MediaType.APPLICATION_JSON).content("{\"revision\":"+called.path("revision").asLong()+",\"kind\":\"check\"}")));
        assertThat(flop.path("board").size()).isEqualTo(3);assertThat(body(request(a,get(path))).path("board")).isEqualTo(flop.path("board"));
        assertThat(flop.path("myHand").path("complete").asBoolean()).isTrue();assertThat(flop.path("myHand").path("cards").size()).isEqualTo(5);
        Set<Integer> known=new HashSet<>();for(JsonNode c:flop.path("board"))known.add(c.asInt());for(JsonNode c:flop.path("players").get(1).path("cards"))known.add(c.asInt());
        for(JsonNode c:flop.path("myHand").path("cards"))assertThat(known).contains(c.asInt());
        request(player(),get(path)).andExpect(status().isConflict());
        request(a,post(path+"/leave")).andExpect(status().isOk());assertThat(body(request(b,get(path))).path("phase").asText()).isEqualTo("showdown");
    }
}
