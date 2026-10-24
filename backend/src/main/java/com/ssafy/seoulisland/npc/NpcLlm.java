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

    /** 지금 동시에 대화를 받을 수 있는 자리 수 ({@link NpcSeats}). 기본은 제한 없음 (이 서버가 직접 부르는 로컬 Ollama) */
    default int capacity() {
        return Integer.MAX_VALUE;
    }

    /** 서버 목소리를 붙여 줄 수 있는 동시 대화 수 (넘으면 브라우저 목소리). 기본은 제한 없음 */
    default int voiceCapacity() {
        return Integer.MAX_VALUE;
    }

    /** 목소리가 밀리고 있나 (그러면 새 대화는 브라우저 목소리로) */
    default boolean voiceSlow() {
        return false;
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
