package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.mvp.ApiProblem;

/** 에이전트 카드 검사 (11 · 12단계 공통): 값 범위 · 허용 콘텐츠 · 모순 · 개인정보 */
class AgentCardRulesTest {

    static Map<String, Object> valid() {
        Map<String, Object> m = new HashMap<>();
        m.put("nickname", "새친구");
        m.put("gender", "f");
        m.put("summary", "느긋한 정원사");
        m.put("speech", "부드러운 존댓말");
        m.put("talk", 40);
        m.put("risk", 30);
        m.put("saving", 70);
        m.put("stats", Map.of("life", 70, "story", 40, "minigame", 20, "social", 45, "explore", 50));
        m.put("likes", List.of("farming", "home"));
        m.put("dislikes", List.of("casino"));
        m.put("casino", "never");
        m.put("wish", "포근한 집");
        m.put("spending", List.of("home", "furniture"));
        return m;
    }

    @Test
    @DisplayName("올바른 카드는 실행기 카드 모양으로 정리되고 기본 외모 색이 채워진다")
    void 정리() {
        Map<String, Object> card = AgentCardRules.normalize(valid());
        assertThat(card).containsEntry("nickname", "새친구").containsEntry("casino", "never");
        assertThat(((Map<?, ?>) card.get("look")).get("skin")).isEqualTo("#e8b48a");
        assertThat(((Map<?, ?>) card.get("stats")).get("life")).isEqualTo(70);
    }

    @Test
    @DisplayName("게임에 없는 콘텐츠 · 범위 밖 성향 · 모순 설정 · 개인정보는 거절")
    void 거절() {
        Map<String, Object> unknown = valid();
        unknown.put("likes", List.of("skydiving"));
        assertThatThrownBy(() -> AgentCardRules.normalize(unknown)).isInstanceOf(ApiProblem.class).hasMessageContaining("게임에 없는");
        Map<String, Object> range = valid();
        range.put("stats", Map.of("life", 120));
        assertThatThrownBy(() -> AgentCardRules.normalize(range)).isInstanceOf(ApiProblem.class);
        Map<String, Object> both = valid();
        both.put("likes", List.of("casino"));
        assertThatThrownBy(() -> AgentCardRules.normalize(both)).isInstanceOf(ApiProblem.class).hasMessageContaining("싫어할 수 없습니다");
        Map<String, Object> saver = valid();
        saver.put("dislikes", List.of());
        saver.put("saving", 90);
        saver.put("casino", "often");
        assertThatThrownBy(() -> AgentCardRules.normalize(saver)).isInstanceOf(ApiProblem.class).hasMessageContaining("저축");
        Map<String, Object> phone = valid();
        phone.put("summary", "연락은 010-1234-5678");
        assertThatThrownBy(() -> AgentCardRules.normalize(phone)).isInstanceOf(ApiProblem.class);
        Map<String, Object> nick = valid();
        nick.put("nickname", "아홉글자닉네임이다");
        assertThatThrownBy(() -> AgentCardRules.normalize(nick)).isInstanceOf(ApiProblem.class);
    }
}
