package com.ssafy.seoulisland.npc;

import java.time.Duration;
import java.util.List;
import java.util.Map;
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

    /**
     * 한가할 때 하는 생각 (설계 ai-npc-world 8-3, S7): 주민이 다음에 할 일 고르기처럼 급하지 않은 일. 플레이어 대화가 줄에 있으면 뒤로 밀리고,
     * 짧게 기다린다. 기본은 보통 대답과 같다 (이 서버 PC 의 Ollama 직접)
     */
    default String think(List<Message> messages) {
        return complete(messages);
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

    default int voiceCapacity(String kind) {
        return voiceCapacity();
    }

    default boolean voiceSlow(String kind) {
        return voiceSlow();
    }

    /**
     * AI 시민 Planner 작업 (docs/agents/ai-citizen-local-qwen-connection.md): 부르는 쪽이 정한 모델 · JSON Schema · 옵션으로 한 번 묻는다.
     * job 은 Ollama /api/chat 칸(model · modelFamily · keepAlive · format · options)만. 기본은 받지 않는다 — relay 모드(GPU PC)만 한다.
     *
     * @throws NpcLlmException 받는 PC 없음 · 시간 초과 · 줄 꽉 참 · 실패
     */
    default String plan(List<Message> messages, Map<String, Object> job, Duration timeout) {
        throw new NpcLlmException("이 LLM 은 시민 Planner 작업을 받지 않음 (relay 모드만)", null);
    }

    /** 지금 Planner 작업을 받을 PC 가 붙어 있나. 기본은 아니다 */
    default boolean planReady() {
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
