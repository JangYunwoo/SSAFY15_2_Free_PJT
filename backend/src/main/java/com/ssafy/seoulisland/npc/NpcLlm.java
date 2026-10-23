package com.ssafy.seoulisland.npc;

import java.util.List;
import java.util.Optional;

/** NPC 대사를 만드는 LLM. 실제 구현은 {@link OllamaNpcLlm}, 테스트는 가짜를 넣는다 */
interface NpcLlm {

    /** 대화 한 줄. role 은 Ollama 와 같은 {@code system · user · assistant} */
    record Message(String role, String content) {
    }

    /**
     * 메시지를 보내고 모델이 만든 본문(JSON 문자열)을 그대로 돌려준다.
     *
     * @throws NpcLlmException 연결 실패 · 시간 초과 · 오류 응답
     */
    String complete(List<Message> messages);

    /** 말의 뜻 벡터 ({@link NpcExamples#EMBED_MODEL}, 모범 대답 고르기용). 못 만들면 빈 값 → 모범 대답 없이 대답한다 */
    default Optional<float[]> embed(String text) {
        return Optional.empty();
    }

    /** 모델을 미리 메모리에 올려 둔다 (첫 대답이 늦지 않게). 기본은 아무것도 안 함 */
    default void warmUp() {
    }

    final class NpcLlmException extends RuntimeException {
        NpcLlmException(String message, Throwable cause) {
            super(message, cause);
        }
    }
}
