package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 생성 옵션은 환경 변수로 바꾸고 되돌린다 (4번 추가할일: kanana 에 맞춘 값을 운영에서 되돌릴 수 있게) */
class OllamaOptionsTest {

    @Test
    @DisplayName("환경 변수가 없으면 기본값 그대로")
    void defaults() {
        assertThat(OllamaNpcLlm.options(OllamaNpcLlm.DEFAULT_OPTIONS, Map.of())).isEqualTo(OllamaNpcLlm.DEFAULT_OPTIONS);
        assertThat(OllamaNpcLlm.DEFAULT_OPTIONS).containsKeys("temperature", "top_p", "top_k", "num_predict", "num_ctx");
    }

    @Test
    @DisplayName("숫자는 덮고, off 는 빼고, 잘못 쓴 값 · 빈 값은 무시한다")
    void overrides() {
        Map<String, Object> o = OllamaNpcLlm.options(Map.of("temperature", 0.7, "top_k", 20, "num_ctx", 4096),
                Map.of("NPC_TEMPERATURE", "0.5", "NPC_REPEAT_PENALTY", "1.1", "NPC_TOP_K", "off", "NPC_NUM_CTX", "많이", "NPC_TOP_P", " "));
        assertThat(o).containsEntry("temperature", 0.5).containsEntry("repeat_penalty", 1.1).containsEntry("num_ctx", 4096)
                .doesNotContainKeys("top_k", "top_p");
        assertThat(OllamaNpcLlm.options(Map.of(), Map.of("NPC_NUM_PREDICT", "160"))).containsEntry("num_predict", 160);
    }
}
