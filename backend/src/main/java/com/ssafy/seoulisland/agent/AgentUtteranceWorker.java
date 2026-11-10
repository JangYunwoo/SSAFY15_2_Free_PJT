package com.ssafy.seoulisland.agent;

import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * 대사 후보 비동기 작업 (로드맵 13단계): 생성 줄 처리 · 벡터 없는 후보에 벡터 붙이기.
 * 채팅 응답 경로에서는 AI 를 부르지 않는다. 서버가 막 켜진 뒤 5분은 쉬고, 1분마다 한 묶음씩.
 */
@Component
public class AgentUtteranceWorker {

    private final AgentUtterances utterances;

    public AgentUtteranceWorker(AgentUtterances utterances) {
        this.utterances = utterances;
    }

    @Scheduled(initialDelay = 300_000, fixedDelay = 60_000)
    public void tick() {
        try {
            utterances.processOne();
            utterances.embedMissing(20);
        } catch (RuntimeException ignored) {
            // 다음 주기에 다시 (채팅 · 게임과 무관)
        }
    }
}
