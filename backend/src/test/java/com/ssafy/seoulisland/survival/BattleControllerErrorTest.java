package com.ssafy.seoulisland.survival;

import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import java.util.*;
import org.junit.jupiter.api.*;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import com.ssafy.seoulisland.identity.auth.*;
import com.ssafy.seoulisland.mvp.MvpExceptionHandler;
import com.ssafy.seoulisland.global.error.ApiV1ExceptionHandler;
import tools.jackson.databind.json.JsonMapper;

/** MVC regression: domain errors must retain status/code even with the real global advice. */
class BattleControllerErrorTest {
    final JsonMapper mapper=new JsonMapper();final BattleStore store=mock(BattleStore.class);
    final BattleService service=new BattleService(store,mapper);
    final PlayerPrincipal me=new PlayerPrincipal(UUID.randomUUID(),UUID.randomUUID(),"error-fixture");
    MockMvc mvc;
    @BeforeEach void setup(){
        when(store.bank(any())).thenReturn(mapper.readTree("{}"));
        SecurityContextHolder.getContext().setAuthentication(UsernamePasswordAuthenticationToken.authenticated(me,null,List.of()));
        mvc=MockMvcBuilders.standaloneSetup(new BattleController(service,store)).setCustomArgumentResolvers(new CurrentPlayerArgumentResolver()).setControllerAdvice(new MvpExceptionHandler(),new ApiV1ExceptionHandler()).build();
    }
    @AfterEach void close(){SecurityContextHolder.clearContext();service.close();}
    @Test void artworkEditingIsGoneAndDoesNotReachStorage() throws Exception {
        mvc.perform(put("/api/v1/survival/battle/artworks/rifle").contentType(MediaType.APPLICATION_JSON).content("{}"))
            .andExpect(status().isGone());
        verifyNoInteractions(store);
    }
    @Test void unknownInviteCodeReturns404RatherThanInternalError()throws Exception{
        mvc.perform(post("/api/v1/survival/battle/join").contentType(MediaType.APPLICATION_JSON).content("{\"code\":\"AAAAAA\"}"))
            .andExpect(status().isNotFound()).andExpect(jsonPath("$.code").value("BATTLE_ROOM_NOT_FOUND")).andExpect(jsonPath("$.message").value("참가 코드를 확인해 주세요"));
    }
    @Test void creatingASecondActiveLobbyReturns409()throws Exception{
        service.create(me,null,"기존 방","public");
        mvc.perform(post("/api/v1/survival/battle/rooms").contentType(MediaType.APPLICATION_JSON).content("{\"mode\":\"create\",\"name\":\"다른 방\",\"visibility\":\"public\"}"))
            .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("BATTLE_ALREADY_JOINED")).andExpect(jsonPath("$.message").value("현재 방에서 나간 뒤 다른 방에 참가해 주세요"));
    }
    @Test void unavailableRoomAndCapacityRetain404And503()throws Exception{
        mvc.perform(post("/api/v1/survival/battle/rooms/"+UUID.randomUUID()+"/join").contentType(MediaType.APPLICATION_JSON).content("{}"))
            .andExpect(status().isNotFound()).andExpect(jsonPath("$.code").value("BATTLE_ROOM_NOT_FOUND"));
        for(int i=0;i<16;i++)service.create(new PlayerPrincipal(UUID.randomUUID(),UUID.randomUUID(),"capacity-fixture"),null,"가득 찬 방","private");
        mvc.perform(post("/api/v1/survival/battle/rooms").contentType(MediaType.APPLICATION_JSON).content("{\"mode\":\"create\",\"name\":\"새 방\"}"))
            .andExpect(status().isServiceUnavailable()).andExpect(jsonPath("$.code").value("BATTLE_BUSY"));
    }
    @Test void invalidCodeKeepsTheExisting400Contract()throws Exception{
        mvc.perform(post("/api/v1/survival/battle/join").contentType(MediaType.APPLICATION_JSON).content("{\"code\":\"x\"}"))
            .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("BATTLE_INVALID_REQUEST"));
    }
}
