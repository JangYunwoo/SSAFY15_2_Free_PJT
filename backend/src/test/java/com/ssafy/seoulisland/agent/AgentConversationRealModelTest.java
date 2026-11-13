package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.net.URI;
import java.net.http.*;
import java.time.Duration;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import com.ssafy.seoulisland.npc.NpcThinkBridge;
import tools.jackson.databind.json.JsonMapper;

/** Opt-in actual local inference using the production contract. Transport is a direct test adapter. */
class AgentConversationRealModelTest {
    @Test @EnabledIfEnvironmentVariable(named="CONVERSATION_REAL_MODEL",matches="1")
    void actualQwenContractAndLatency() {
        var json=JsonMapper.builder().build();var http=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();
        var brain=mock(NpcThinkBridge.class);
        when(brain.converse(anyList(),anyMap(),any())).thenAnswer(inv -> {
            List<String[]> messages=inv.getArgument(0);Map<String,Object> job=inv.getArgument(1);
            Map<String,Object> body=new LinkedHashMap<>(job);body.put("think",false);body.put("stream",false);
            body.put("messages",messages.stream().map(m -> Map.of("role",m[0],"content",m[1])).toList());
            var response=http.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:11434/api/chat")).timeout(Duration.ofSeconds(45))
                    .header("Content-Type","application/json").POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body))).build(),HttpResponse.BodyHandlers.ofString());
            return new NpcThinkBridge.PlanReply(json.readTree(response.body()).path("message").path("content").asString(),null);
        });
        var model=new AgentConversationModel(brain,json);List<Long> times=new ArrayList<>();int valid=0;
        for(String input:List.of("산책하면서 이야기할까?","오늘 기분이 어때?","이런 색 조합은 어떻게 생각해?","내 취미 얘기 좀 들어줄래?","네 집은 어디에 있어?","같이 놀자는 건 취소할게")) {
            long start=System.nanoTime();var result=model.answer(input,"차분하고 짧게 말함",List.of(),true);long ms=(System.nanoTime()-start)/1_000_000;
            times.add(ms);if(result.code()==null)valid++;
            System.out.println("CONVERSATION_MODEL_SAMPLE intent="+result.intent()+" code="+result.code()+" ms="+ms);
            assertThat(result.code()).isNull();assertThat(result.reply()).doesNotContain("따라갈게","탔어","도착했어");
        }
        times.sort(Long::compare);System.out.println("CONVERSATION_MODEL_SUMMARY samples="+times.size()+" valid="+valid+" p95_ms="+times.get((int)Math.ceil(times.size()*.95)-1));
    }
}
