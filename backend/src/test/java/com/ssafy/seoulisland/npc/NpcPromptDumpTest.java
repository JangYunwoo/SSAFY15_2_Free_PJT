package com.ssafy.seoulisland.npc;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.npc.NpcChatService.ChatRequest;

/**
 * 부하 테스트용 (tools/npc-load-test.py): 서버가 실제로 모델에 보내는 대화(성격 · 예시 · 고른 모범 대답 · 이번 말)와
 * 실제 대답 대사를 build/npc-load/prompts.json 에 남긴다. 이 PC 의 Ollama 로 김싸피 진단 말 40개를 한 번씩 돌린다.
 *
 * <pre>NPC_DUMP=true ./gradlew test --tests '*NpcPromptDumpTest'</pre>
 */
@EnabledIfEnvironmentVariable(named = "NPC_DUMP", matches = "true")
class NpcPromptDumpTest {

    @Test
    void dump() throws Exception {
        NpcProperties props = new NpcProperties(true, System.getenv("NPC_OLLAMA_URL"), System.getenv("NPC_MODEL"),
                java.time.Duration.ofSeconds(120), 1000, java.time.Duration.ofMinutes(1), null, false);
        OllamaNpcLlm ollama = new OllamaNpcLlm(props, NpcChatServiceTest.JSON);
        List<Map<String, Object>> out = new ArrayList<>();
        // 실제 Ollama 로 답하게 하면서 보낸 메시지를 가로챈다 (말 벡터도 실제로 만들어 모범 대답이 실제처럼 골라진다)
        NpcLlm recording = new NpcLlm() {
            @Override
            public String complete(List<Message> messages) {
                String reply = ollama.complete(messages);
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("messages", messages);
                m.put("reply", reply);
                out.add(m);
                return reply;
            }

            @Override
            public java.util.Optional<float[]> embed(String text) {
                return ollama.embed(text);
            }
        };
        List<NpcEvalTest.Case> cases = new ArrayList<>(NpcEvalTest.KIM);
        cases.addAll(NpcEvalTest.KIM_HOLDOUT);
        for (NpcEvalTest.Case c : cases) {
            NpcChatServiceTest.FakeMemory memory = new NpcChatServiceTest.FakeMemory();
            PlayerPrincipal me = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "지민");
            NpcChatService service = NpcChatServiceTest.service(recording, true, 1000, new NpcChatServiceTest.FakeStage(), memory);
            NpcChatServiceTest.seed(service, me.playerId(), c.npc(), c.history());
            service.chat(me, c.npc(), new ChatRequest(c.says(), c.history(), "12:00"));
        }
        Path file = Path.of("build/npc-load/prompts.json");
        Files.createDirectories(file.getParent());
        Files.writeString(file, NpcChatServiceTest.JSON.writeValueAsString(Map.of("model", props.model(), "prompts", out)));
        System.out.println("NPC 부하 테스트 프롬프트: " + file.toAbsolutePath() + " (" + out.size() + "개)");
    }
}
