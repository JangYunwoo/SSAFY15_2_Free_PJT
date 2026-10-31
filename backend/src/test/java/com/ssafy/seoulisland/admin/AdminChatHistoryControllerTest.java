package com.ssafy.seoulisland.admin;

import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.ssafy.seoulisland.global.error.ApiV1ExceptionHandler;
import com.ssafy.seoulisland.identity.auth.CurrentPlayerArgumentResolver;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.IslandChatHistory;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class AdminChatHistoryControllerTest {
    final PlayerPrincipal admin = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "관리자");
    final PlayerPrincipal member = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "주민");
    final Instant from = Instant.parse("2026-10-01T00:00:00Z");
    final Instant to = Instant.parse("2026-10-02T00:00:00Z");
    IslandChatHistory history;
    AdminAuditLog audit;
    JdbcTemplate sql;
    MockMvc mvc;

    @BeforeEach void setUp() {
        var source = new DriverManagerDataSource("jdbc:h2:mem:" + UUID.randomUUID()
                + ";MODE=PostgreSQL;DB_CLOSE_DELAY=-1", "sa", "");
        sql = new JdbcTemplate(source);
        sql.execute("CREATE TABLE accounts(id UUID PRIMARY KEY, role VARCHAR(20), status VARCHAR(20))");
        sql.update("INSERT INTO accounts VALUES (?, 'ADMIN', 'ACTIVE')", admin.accountId());
        sql.update("INSERT INTO accounts VALUES (?, 'PLAYER', 'ACTIVE')", member.accountId());
        history = mock(IslandChatHistory.class);
        audit = mock(AdminAuditLog.class);
        var guard = new AdminGuard(JdbcClient.create(source), new GitLabProperties(null, null, null, null, List.of()));
        mvc = MockMvcBuilders.standaloneSetup(new AdminChatHistoryController(guard, history, audit))
                .setCustomArgumentResolvers(new CurrentPlayerArgumentResolver())
                .setControllerAdvice(new AdminExceptionHandler(), new ApiV1ExceptionHandler()).build();
    }

    MockHttpServletRequestBuilder query() {
        return get("/api/v1/admin/chat-history").param("from", from.toString()).param("to", to.toString());
    }

    ResultActions request(PlayerPrincipal who, MockHttpServletRequestBuilder query) throws Exception {
        if (who != null) SecurityContextHolder.getContext().setAuthentication(
                UsernamePasswordAuthenticationToken.authenticated(who, null, List.of()));
        try { return mvc.perform(query); }
        finally { SecurityContextHolder.clearContext(); }
    }

    @Test void anonymousMemberAndRevokedOrSuspendedAdminCannotReadHistory() throws Exception {
        request(null, query()).andExpect(status().isUnauthorized()).andExpect(jsonPath("$.code").value("AUTH_REQUIRED"));
        request(member, query()).andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("NOT_OWNER"));
        sql.update("UPDATE accounts SET status='SUSPENDED' WHERE id=?", admin.accountId());
        request(admin, query()).andExpect(status().isForbidden());
        sql.update("UPDATE accounts SET status='ACTIVE', role='PLAYER' WHERE id=?", admin.accountId());
        request(admin, query()).andExpect(status().isForbidden());
        verifyNoInteractions(history);
        verifyNoInteractions(audit);
    }

    @Test void activeAdminGetsStableMessageIdPrivatePlaceIsoTimestampAndCursor() throws Exception {
        var message = new IslandChatHistory.Message(UUID.randomUUID(), member.playerId(), "m123", "당시 이름",
                "space:" + UUID.randomUUID(), "집 대화", from);
        when(history.search(from, to, 123L, 2)).thenReturn(new IslandChatHistory.Page(List.of(message), "121"));
        request(admin, query().param("before", "123").param("size", "2"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].id").value(message.id().toString()))
                .andExpect(jsonPath("$.items[0].playerId").value(member.playerId().toString()))
                .andExpect(jsonPath("$.items[0].publicId").value("m123"))
                .andExpect(jsonPath("$.items[0].name").value("당시 이름"))
                .andExpect(jsonPath("$.items[0].place").value(message.place()))
                .andExpect(jsonPath("$.items[0].text").value("집 대화"))
                .andExpect(jsonPath("$.items[0].at").value(from.toString()))
                .andExpect(jsonPath("$.nextCursor").value("121"));
        verify(history).search(from, to, 123L, 2);
        // 열람은 감사 로그에 남는다 (조회 범위만, 채팅 글은 남기지 않음)
        verify(audit).recordForAccount(eq(admin.accountId()), eq("CHAT_HISTORY_VIEW"), eq("CHAT_HISTORY"), isNull(),
                eq("채팅 기록 조회"), eq(Map.of("from", from.toString(), "to", to.toString(), "size", 2, "before", "123")));
    }

    @Test void defaultPageSizeIsFiftyAndEmptyPageHasNullCursor() throws Exception {
        when(history.search(from, to, null, 50)).thenReturn(new IslandChatHistory.Page(List.of(), null));
        request(admin, query()).andExpect(status().isOk()).andExpect(jsonPath("$.items").isEmpty())
                .andExpect(jsonPath("$.nextCursor").isEmpty());
        verify(history).search(from, to, null, 50);
    }

    @Test void malformedMissingAndOutOfRangeParametersReturnInvalidParam() throws Exception {
        for (Map<String, String> params : List.of(
                Map.of("from", "bad"), Map.of("to", "bad"), Map.of("from", to.toString()),
                Map.of("from", to.plusSeconds(1).toString()), Map.of("size", "0"), Map.of("size", "101"),
                Map.of("size", "x"), Map.of("before", "0"), Map.of("before", "-1"),
                Map.of("before", "x"), Map.of("before", "999999999999999999999999"))) {
            var all = new java.util.HashMap<>(Map.of("from", from.toString(), "to", to.toString()));
            all.putAll(params);
            var query = get("/api/v1/admin/chat-history");
            all.forEach((key, value) -> query.param(key, value));
            request(admin, query).andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("INVALID_PARAM"));
        }
        request(admin, get("/api/v1/admin/chat-history").param("to", to.toString()))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("INVALID_PARAM"));
        request(admin, get("/api/v1/admin/chat-history").param("from", from.toString()))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("INVALID_PARAM"));
        request(admin, get("/api/v1/admin/chat-history").param("from", "bad").param("to", to.toString()))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("INVALID_PARAM"));
        verifyNoInteractions(history);
    }
}
