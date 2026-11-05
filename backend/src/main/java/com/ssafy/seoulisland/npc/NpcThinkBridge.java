package com.ssafy.seoulisland.npc;

import java.util.List;
import java.util.Optional;

import org.springframework.stereotype.Component;

/**
 * NPC 패키지 밖(AI 에이전트 유저, {@code agent} 패키지)이 주민 뇌와 같은 LLM 길을 쓰게 하는 얇은 문.
 *
 * <p>{@link NpcLlm#think} — 플레이어 대화보다 뒤로 밀리는 "한가할 때 생각" 줄 (릴레이면 GPU PC, 없으면 로컬 Ollama).
 * 쓸 수 있는 자리가 없으면({@link NpcLlm#capacity()} 0) 묻지 않고 비어 있는 값을 돌려준다 → 부르는 쪽이 규칙으로 고른다.
 */
@Component
public class NpcThinkBridge {

    private final NpcLlm llm;

    NpcThinkBridge(NpcLlm llm) {
        this.llm = llm;
    }

    /** 지금 생각을 맡길 LLM 자리가 있나 (릴레이 PC 가 켜져 있나) */
    public boolean available() {
        return llm.capacity() > 0;
    }

    /** system · user 두 줄을 보내고 모델이 만든 본문을 받는다. 자리가 없거나 실패하면 비어 있음 */
    public Optional<String> think(String system, String user) {
        if (!available()) {
            return Optional.empty();
        }
        try {
            String out = llm.think(List.of(new NpcLlm.Message("system", system), new NpcLlm.Message("user", user)));
            return out == null || out.isBlank() ? Optional.empty() : Optional.of(out);
        } catch (RuntimeException e) {
            return Optional.empty();
        }
    }
}
