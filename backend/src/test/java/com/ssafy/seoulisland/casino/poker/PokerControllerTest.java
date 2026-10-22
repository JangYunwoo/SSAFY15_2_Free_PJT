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
        long rev=started.path("revision").asLong();String action="{\"revision\":"+rev+",\"kind\":\"call\",\"playerId\":\""+b.playerId()+"\"}";
        var called=body(request(a,post(path+"/actions").contentType(MediaType.APPLICATION_JSON).content(action)));
        assertThat(called.path("turn").asText()).isEqualTo(b.playerId().toString());assertThat(called.path("pot").asInt()).isEqualTo(40);
        request(a,post(path+"/actions").contentType(MediaType.APPLICATION_JSON).content(action)).andExpect(status().isConflict());
        var flop=body(request(b,post(path+"/actions").contentType(MediaType.APPLICATION_JSON).content("{\"revision\":"+called.path("revision").asLong()+",\"kind\":\"check\"}")));
        assertThat(flop.path("board").size()).isEqualTo(3);assertThat(body(request(a,get(path))).path("board")).isEqualTo(flop.path("board"));
        request(player(),get(path)).andExpect(status().isConflict());
        request(a,post(path+"/leave")).andExpect(status().isOk());assertThat(body(request(b,get(path))).path("phase").asText()).isEqualTo("showdown");
    }
}
