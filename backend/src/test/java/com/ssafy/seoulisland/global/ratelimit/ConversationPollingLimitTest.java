package com.ssafy.seoulisland.global.ratelimit;

import static org.assertj.core.api.Assertions.*;
import java.time.Duration;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.*;
import tools.jackson.databind.json.JsonMapper;

class ConversationPollingLimitTest {
    @Test void keepaliveDoesNotExhaustChatWritesButBothBudgetsRemainBounded() throws Exception {
        var filter=new RateLimitFilter(JsonMapper.builder().build(),2,3,Duration.ofMinutes(1));
        for(int i=0;i<3;i++)assertThat(send(filter,"/api/v1/agent-conversations/keepalive")).isEqualTo(200);
        assertThat(send(filter,"/api/v1/agent-conversations/keepalive")).isEqualTo(429);
        for(int i=0;i<2;i++)assertThat(send(filter,"/api/v1/agent-conversations/turn")).isEqualTo(200);
        assertThat(send(filter,"/api/v1/agent-conversations/turn")).isEqualTo(429);
    }
    private int send(RateLimitFilter filter,String path) throws Exception {
        var response=new MockHttpServletResponse();
        filter.doFilter(new MockHttpServletRequest("POST",path),response,new MockFilterChain());
        return response.getStatus();
    }
}
