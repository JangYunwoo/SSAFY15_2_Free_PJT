package com.ssafy.seoulisland.survival;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.agent.AgentAccounts;
import com.ssafy.seoulisland.agent.AgentGameSkill;
import com.ssafy.seoulisland.global.error.ApiV1ExceptionHandler;
import com.ssafy.seoulisland.identity.auth.CurrentPlayerArgumentResolver;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.MvpExceptionHandler;

import tools.jackson.databind.json.JsonMapper;

/**
 * 시민 실행기 배틀 상주 자리 API — 정상 참여 거절은 선언한 4xx · 코드로, 처리 못 한 장애는 그대로 5xx (실제 전역 오류 처리기와 함께).
 * ai-perf-20261112g: 상주 방 만석 · 교대 쉼이 500 으로 나가 부하테스트 안전 중단을 일으켰다.
 */
class BattleAgentControllerErrorTest {

    final JsonMapper mapper = new JsonMapper();
    final BattleStore store = mock(BattleStore.class);
    final AgentAccounts accounts = mock(AgentAccounts.class);
    final AdminGuard admins = mock(AdminGuard.class);
    @SuppressWarnings("unchecked")
    final ObjectProvider<AgentGameSkill> skills = mock(ObjectProvider.class);
    BattleService service = new BattleService(store, mapper);

    MockMvc mvc(BattleService battle, PlayerPrincipal me) {
        SecurityContextHolder.getContext().setAuthentication(UsernamePasswordAuthenticationToken.authenticated(me, null, List.of()));
        return MockMvcBuilders.standaloneSetup(new BattleAgentController(battle, accounts, admins, skills))
                .setCustomArgumentResolvers(new CurrentPlayerArgumentResolver())
                .setControllerAdvice(new MvpExceptionHandler(), new ApiV1ExceptionHandler()).build();
    }

    PlayerPrincipal agent() {
        PlayerPrincipal p = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "시민");
        when(accounts.isAgent(p.playerId())).thenReturn(true);
        return p;
    }

    @AfterEach
    void close() {
        SecurityContextHolder.clearContext();
        service.close();
    }

    @Test
    @DisplayName("빈자리가 있으면 자리 배정 200 (그대로)")
    void 자리_배정() throws Exception {
        PlayerPrincipal me = agent();
        mvc(service, me).perform(post("/api/v1/survival/battle/agent/seat"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.roomId").exists());
    }

    @Test
    @DisplayName("상주 방이 모두 차면 409 ARENA_FULL · details.reason=ROOMS_FULL (500 이 아님)")
    void 방_만석() throws Exception {
        for (int i = 0; i < 6; i++) service.seatResident(UUID.randomUUID(), "앞" + i);
        PlayerPrincipal me = agent();
        mvc(service, me).perform(post("/api/v1/survival/battle/agent/seat"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("ARENA_FULL"))
                .andExpect(jsonPath("$.details.reason").value("ROOMS_FULL"));
    }

    @Test
    @DisplayName("방금 한 판 하고 교대 쉬는 중이면 409 ARENA_FULL · details.reason=RESTING")
    void 교대_쉼() throws Exception {
        PlayerPrincipal me = agent();
        service.restingUntil.put(me.playerId(), System.currentTimeMillis() + 60_000);
        mvc(service, me).perform(post("/api/v1/survival/battle/agent/seat"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("ARENA_FULL"))
                .andExpect(jsonPath("$.details.reason").value("RESTING"));
    }

    @Test
    @DisplayName("에이전트가 아니면 403 AGENT_ONLY (선언한 상태)")
    void 에이전트_아님() throws Exception {
        PlayerPrincipal me = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "사람");
        mvc(service, me).perform(post("/api/v1/survival/battle/agent/seat"))
                .andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("AGENT_ONLY"));
    }

    @Test
    @DisplayName("예상하지 못한 장애(처리 못 한 예외)는 그대로 500")
    void 진짜_장애는_5xx() throws Exception {
        PlayerPrincipal me = agent();
        BattleService broken = mock(BattleService.class);
        when(broken.seatResident(any(), any())).thenThrow(new IllegalStateException("db down"));
        mvc(broken, me).perform(post("/api/v1/survival/battle/agent/seat"))
                .andExpect(status().isInternalServerError());
    }

    @Test
    @DisplayName("용량 부족처럼 선언한 503 은 503 그대로 (4xx 로 바꾸지 않음)")
    void 선언한_503_유지() throws Exception {
        PlayerPrincipal me = agent();
        BattleService busy = mock(BattleService.class);
        when(busy.seatResident(any(), any())).thenThrow(new com.ssafy.seoulisland.mvp.ApiProblem(503, "BATTLE_BUSY", "슬롯 없음"));
        mvc(busy, me).perform(post("/api/v1/survival/battle/agent/seat"))
                .andExpect(status().isServiceUnavailable()).andExpect(jsonPath("$.code").value("BATTLE_BUSY"))
                .andExpect(jsonPath("$.details").doesNotExist());
    }
}
