package com.ssafy.seoulisland.npc;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

import com.ssafy.seoulisland.npc.NpcLlm.NpcLlmException;

/**
 * 서버가 뜬 뒤 NPC 모델을 미리 GPU 에 올린다. 안 하면 첫 플레이어가 모델 로딩(약 1분)을 기다린다.
 * 기동을 막지 않게 별도 스레드에서 하고, 실패해도 경고만 남긴다 (대화는 그때 다시 올리거나 고정 대사로 대답).
 * relay 모드는 모델이 GPU PC 에 있어서 하지 않는다.
 */
@Component
@ConditionalOnProperty(name = "app.npc.mode", havingValue = "direct", matchIfMissing = true)
class NpcWarmup {

    private static final Logger log = LoggerFactory.getLogger(NpcWarmup.class);

    private final NpcProperties props;
    private final NpcLlm llm;

    NpcWarmup(NpcProperties props, NpcLlm llm) {
        this.props = props;
        this.llm = llm;
    }

    @EventListener(ApplicationReadyEvent.class)
    void onReady() {
        if (props.enabled() && props.warmup()) {
            Thread.ofVirtual().name("npc-warmup").start(this::run);
        }
    }

    void run() {
        long started = System.nanoTime();
        try {
            llm.warmUp();
            log.info("NPC 모델 예열 완료: model={} keepAlive={} {}초", props.model(), props.keepAlive(),
                    (System.nanoTime() - started) / 1_000_000_000);
        } catch (NpcLlmException e) {
            log.warn("NPC 모델 예열 실패 (Ollama 가 켜져 있는지 확인): model={} {}", props.model(), e.getMessage());
        }
    }
}
