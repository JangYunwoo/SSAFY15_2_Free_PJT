package com.ssafy.seoulisland.npc;

import java.time.Duration;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 로컬 LLM NPC 설정 (app.npc.*). 대사는 이 PC 의 Ollama 가 만들고, 서버는 성격 설명 · 입력 검사 · 응답 검사만 한다.
 *
 * <p>Ollama 가 꺼져 있어도 앱은 정상 기동한다. 대화 API 만 {@code 503 NPC_UNAVAILABLE} 을 주고
 * 프런트는 NPC 의 고정 대사를 보여 준다.
 *
 * @param enabled     NPC 대화 스위치 ({@code NPC_ENABLED})
 * @param ollamaUrl   Ollama 주소 ({@code NPC_OLLAMA_URL}). 로컬 인터페이스만 쓰고 인터넷에 공개하지 않는다
 * @param model       Ollama 모델 이름 ({@code NPC_MODEL})
 * @param timeout     한 번 대답을 기다리는 최대 시간. 모델을 처음 GPU 에 올릴 때는 더 걸릴 수 있다
 * @param keepAlive   마지막 대화 뒤 모델을 GPU 에 올려 두는 시간 (Ollama keep_alive, 예: 24h · 30m)
 * @param warmup      서버가 뜨면 모델을 미리 GPU 에 올려 첫 대답도 바로 나오게 할지 ({@code NPC_WARMUP})
 * @param chatLimit   한 회원이 {@code chatWindow} 안에 보낼 수 있는 말 수
 * @param chatWindow  말 수를 세는 창
 */
@ConfigurationProperties(prefix = "app.npc")
public record NpcProperties(Boolean enabled, String ollamaUrl, String model, Duration timeout,
        Integer chatLimit, Duration chatWindow, String keepAlive, Boolean warmup) {

    /**
     * 기본 대화 모델: 카카오 Kanana 1.5 8B (Apache 2.0). 같은 진단 질문에서 qwen3:8b 보다 한국어 문맥이 훨씬 자연스러웠다
     * (어색한 대답 20개 중 qwen3 10 · EXAONE 3.5 3 · Kanana 3~4, EXAONE 은 비상업 라이선스). 릴레이 PC 에 같은 이름으로 받아 둬야 한다
     */
    static final String DEFAULT_MODEL = "hf.co/DevQuasar/kakaocorp.kanana-1.5-8b-instruct-2505-GGUF:Q4_K_M";

    public NpcProperties {
        enabled = enabled != null && enabled;
        ollamaUrl = ollamaUrl == null || ollamaUrl.isBlank() ? "http://127.0.0.1:11434" : ollamaUrl.strip().replaceAll("/+$", "");
        model = model == null || model.isBlank() ? DEFAULT_MODEL : model.strip();
        timeout = timeout == null ? Duration.ofSeconds(30) : timeout;
        chatLimit = chatLimit == null ? 20 : chatLimit;
        chatWindow = chatWindow == null ? Duration.ofMinutes(1) : chatWindow;
        keepAlive = keepAlive == null || keepAlive.isBlank() ? "24h" : keepAlive.strip();
        warmup = warmup != null && warmup;
        if (!ollamaUrl.matches("^https?://\\S+$")) {
            throw new IllegalArgumentException("app.npc.ollama-url(NPC_OLLAMA_URL) 은 http:// 또는 https:// 주소여야 합니다");
        }
        if (timeout.isNegative() || timeout.isZero() || chatLimit < 1 || chatWindow.isNegative() || chatWindow.isZero()) {
            throw new IllegalArgumentException("app.npc.timeout · chat-window 는 0보다 크고 chat-limit 은 1 이상이어야 합니다");
        }
    }
}
