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

    @Test
    @DisplayName("목표 종류: 1~3개를 섞을 수 있고, 꿈 문장이 없으면 첫 종류로 채우며, 없는 종류 · 저축형 도박 중독은 거절")
    void 목표_종류() {
        Map<String, Object> mixed = valid();
        mixed.remove("wish");
        mixed.put("goalTypes", List.of("FISH_DEX", "HOME_OWNER"));
        Map<String, Object> card = AgentCardRules.normalize(mixed);
        assertThat(card).containsEntry("goalTypes", List.of("FISH_DEX", "HOME_OWNER")).containsEntry("wish", "수산생물 도감 200종 채우기");
        Map<String, Object> unknown = valid();
        unknown.put("goalTypes", List.of("ASTRONAUT"));
        assertThatThrownBy(() -> AgentCardRules.normalize(unknown)).isInstanceOf(ApiProblem.class);
        Map<String, Object> many = valid();
        many.put("goalTypes", List.of("RICH", "GAME_ADDICT", "FISH_DEX", "SOCIAL"));
        assertThatThrownBy(() -> AgentCardRules.normalize(many)).isInstanceOf(ApiProblem.class);
        Map<String, Object> saverGambler = valid(); // 저축 70 · 카지노 never
        saverGambler.put("goalTypes", List.of("GAMBLER"));
        assertThatThrownBy(() -> AgentCardRules.normalize(saverGambler)).isInstanceOf(ApiProblem.class);
    }

    @Test
    @DisplayName("목표 종류 무작위 뽑기: 1~3개, 돈 많이 벌기와 효율적으로 벌기는 같이 안 나온다")
    void 목표_종류_뽑기() {
        java.util.Random rng = new java.util.Random(7);
        java.util.Set<String> seen = new java.util.HashSet<>();
        for (int i = 0; i < 300; i++) {
            List<String> t = AgentGoalTypes.draw(rng);
            assertThat(t).hasSizeBetween(1, 3).doesNotHaveDuplicates();
            assertThat(t.contains("RICH") && t.contains("EFFICIENT")).isFalse();
            seen.addAll(t);
        }
        assertThat(seen).containsExactlyInAnyOrderElementsOf(AgentGoalTypes.CODES);
    }

    @Test
    @DisplayName("성격 · 말투 · 경제 성향 종류는 목록 안에서만 받고 카드에 남긴다")
    void 종류_칸() {
        Map<String, Object> typed = valid();
        typed.put("personalityType", "CALM");
        typed.put("speechType", "SOFT_POLITE");
        typed.put("economyType", "SAVER");
        assertThat(AgentCardRules.normalize(typed)).containsEntry("personalityType", "CALM").containsEntry("economyType", "SAVER");
        Map<String, Object> wrong = valid();
        wrong.put("speechType", "SHOUTING");
        assertThatThrownBy(() -> AgentCardRules.normalize(wrong)).isInstanceOf(ApiProblem.class);
        Map<String, Object> none = valid();
        none.put("goalTypes", List.of());
        assertThat(AgentCardRules.normalize(none)).doesNotContainKey("goalTypes");
        assertThat(AgentOptions.economyOf(90, 10)).isEqualTo("SAVER");
        assertThat(AgentOptions.economyOf(20, 90)).isEqualTo("RISKY");
    }

    @Test
    @org.junit.jupiter.api.DisplayName("대출 허용은 true · false 만 저장하고, 없으면 칸을 만들지 않는다")
    void 대출_허용() {
        Map<String, Object> in = new HashMap<>(valid());
        assertThat(AgentCardRules.normalize(in)).doesNotContainKey("loanOk");
        in.put("loanOk", false);
        assertThat(AgentCardRules.normalize(in)).containsEntry("loanOk", false);
        in.put("loanOk", "yes");
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> AgentCardRules.normalize(in)).hasMessageContaining("loanOk");
    }
}
