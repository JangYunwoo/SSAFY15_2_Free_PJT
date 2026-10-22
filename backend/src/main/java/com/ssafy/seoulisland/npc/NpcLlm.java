package com.ssafy.seoulisland.npc;

import java.util.List;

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

    final class NpcLlmException extends RuntimeException {
        NpcLlmException(String message, Throwable cause) {
            super(message, cause);
        }
    }
}
