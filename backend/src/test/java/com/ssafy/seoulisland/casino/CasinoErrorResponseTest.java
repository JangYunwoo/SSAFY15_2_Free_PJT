package com.ssafy.seoulisland.casino;

import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.MvpExceptionHandler;
import com.ssafy.seoulisland.global.error.ApiV1ExceptionHandler;

class CasinoErrorResponseTest {
    @Test
    void disabledCasinoReturnsItsActualErrorInsteadOfInternalError() throws Exception {
        var service = org.mockito.Mockito.mock(CasinoService.class);
        when(service.status()).thenThrow(new ApiProblem(503, "CASINO_DISABLED", "카지노는 현재 개발 테스트에서만 열려 있어요."));
        var mvc = MockMvcBuilders.standaloneSetup(new CasinoController(service))
                .setControllerAdvice(new MvpExceptionHandler(), new ApiV1ExceptionHandler())
                .build();

        mvc.perform(get("/api/v1/casino"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.code").value("CASINO_DISABLED"));
    }
}
