package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;
import java.util.Random;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 닉네임 후보 · 검사 (2026-11-07): 낱말 조합 · 욕설/사칭 · 같은/숫자만 다른/비슷한 이름 · 목표 다시 뽑기. */
class AgentNicknamesTest {

    @Test
    @DisplayName("욕설 · 관리자 사칭은 막는다 (공백 · 숫자 · 비슷한 글자로 숨겨도)")
    void 금칙() {
        for (String bad : List.of("운영자곰", "관리자", "GM", "admin12", "a d m i n", "씨발곰", "시1발", "매니저", "개새끼", "ㅅㅂ곰", "공식계정")) {
            assertThat(AgentNicknames.rejection(bad, List.of())).as(bad).isNotNull();
            assertThat(AgentNicknames.rejection(bad, List.of()).code()).as(bad).isIn("BANNED_NICKNAME", "INVALID_NICKNAME");
        }
        assertThat(AgentNicknames.rejection("졸린고등어", List.of())).isNull();
    }

    @Test
    @DisplayName("같은 이름 · 숫자만 다른 이름 · 한 글자만 다른 이름은 막고, 메시지에 기존 이름을 넣지 않는다")
    void 중복과_유사() {
        List<String> existing = List.of("바다", "고등어왕", "Mina");
        assertThat(AgentNicknames.rejection("바다", existing).code()).isEqualTo("ALREADY_EXISTS");
        assertThat(AgentNicknames.rejection("mina", existing).code()).as("대소문자 무시").isEqualTo("ALREADY_EXISTS");
        assertThat(AgentNicknames.rejection("바다11", existing).code()).isEqualTo("SIMILAR_NICKNAME");
        assertThat(AgentNicknames.rejection("7바다", existing).code()).isEqualTo("SIMILAR_NICKNAME");
        assertThat(AgentNicknames.rejection("고등어왕99", existing).code()).isEqualTo("SIMILAR_NICKNAME");
        assertThat(AgentNicknames.rejection("고등어킹", existing).code()).as("한 글자만 다름").isEqualTo("SIMILAR_NICKNAME");
        assertThat(AgentNicknames.rejection("고등어킹", existing).message()).doesNotContain("고등어왕");
        assertThat(AgentNicknames.rejection("1234", existing).code()).isEqualTo("INVALID_NICKNAME");
        assertThat(AgentNicknames.rejection("바람", existing)).as("두 글자 이름은 같을 때만").isNull();
        assertThat(AgentNicknames.rejection("말랑수달", existing)).isNull();
    }

    @Test
    @DisplayName("후보: 요청 수만큼, 서로 겹치지 않고, 기존 이름 · 서로와 비슷하지 않으며 모두 검사를 통과")
    void 후보() {
        List<String> existing = new ArrayList<>(List.of("졸린고등어", "한강낚시꾼", "말랑수달"));
        for (long seed = 0; seed < 20; seed++) {
            List<String> c = AgentNicknames.candidates(5, new Random(seed), existing);
            assertThat(c).hasSize(5).doesNotHaveDuplicates().doesNotContainAnyElementsOf(existing);
            List<String> seen = new ArrayList<>(existing);
            for (String n : c) {
                assertThat(AgentNicknames.problem(n, seen)).as(n).isNull();
                assertThat(n.length()).isBetween(2, 8);
                seen.add(n);
            }
        }
        assertThat(AgentNicknames.candidates(99, new Random(1), List.of())).hasSize(10);
    }

    @Test
    @DisplayName("후보는 실제 유저 이름을 쓰지 않는다: 낱말 조합으로만 만들어 유저 이름과 같거나 비슷한 것은 빠진다")
    void 유저_이름_안_베낌() {
        List<String> humans = new ArrayList<>();
        Random r = new Random(7);
        for (int i = 0; i < 200; i++) humans.add(AgentNicknames.draw(r));
        humans.removeIf(java.util.Objects::isNull);
        List<String> c = AgentNicknames.candidates(10, new Random(8), humans);
        for (String n : c) {
            assertThat(humans).doesNotContain(n);
            assertThat(AgentNicknames.problem(n, humans)).isNull();
        }
    }

    @Test
    @DisplayName("목표 충돌은 지우지 않고 다시 뽑아 늘 1~3개: 저축형/카지노 안 함 + 도박, 돈 벌기 + 효율")
    void 목표_다시_뽑기() {
        for (long seed = 0; seed < 300; seed++) {
            Random rng = new Random(seed);
            List<String> got = AgentGoalTypes.resolve(List.of("GAMBLER"), 90, "never", 80, rng);
            assertThat(got).hasSize(1).doesNotContain("GAMBLER");
            List<String> three = AgentGoalTypes.resolve(List.of("RICH", "EFFICIENT", "GAMBLER"), 85, "rarely", 80, rng);
            assertThat(three).hasSize(3).doesNotHaveDuplicates().doesNotContain("GAMBLER");
            assertThat(three.contains("RICH") && three.contains("EFFICIENT")).isFalse();
            List<String> fresh = AgentGoalTypes.resolve(List.of(), 50, "sometimes", 80, rng);
            assertThat(fresh.size()).isBetween(1, 3);
        }
        assertThat(AgentGoalTypes.resolve(List.of("GAMBLER", "FISH_DEX"), 20, "often", 80, new Random(1)))
                .as("안 부딪히면 그대로").containsExactly("GAMBLER", "FISH_DEX");
    }

    @Test
    @DisplayName("규칙 생성기 카드는 목표가 늘 1~3개이고 저축형인데 도박 목표를 갖지 않는다")
    void 규칙_생성_목표() {
        for (long seed = 0; seed < 300; seed++) {
            @SuppressWarnings("unchecked")
            java.util.Map<String, Object> card = new AgentGenerator(null, null, null, null, null).ruleDraft(new Random(seed));
            List<String> goals = ((List<?>) card.get("goalTypes")).stream().map(String::valueOf).toList();
            assertThat(goals.size()).as("seed " + seed).isBetween(1, 3);
            if (((Number) card.get("saving")).intValue() >= 70) assertThat(goals).doesNotContain("GAMBLER");
        }
    }

    @Test
    @DisplayName("생성기 닉네임에는 숫자 꼬리가 없다 (한국어 · 외국어 모든 유형, 낱말 조합 후보)")
    void 숫자_꼬리_없음() {
        assertThat(AgentNicknames.digitTail("바다11")).isTrue();
        assertThat(AgentNicknames.digitTail("Moss42")).isTrue();
        assertThat(AgentNicknames.digitTail("바다")).isFalse();
        assertThat(AgentNicknames.digitTail("1004")).isFalse(); // 숫자만은 다른 검사(INVALID_NICKNAME)
        for (long seed = 0; seed < 300; seed++) {
            Random rng = new Random(seed);
            String drawn = AgentNicknames.draw(rng);
            if (drawn != null) assertThat(AgentNicknames.digitTail(drawn)).as(drawn).isFalse();
            for (String style : AgentIdentity.NICKNAME_STYLES) {
                String n = AgentIdentity.nickname(style, "en-US", rng);
                assertThat(AgentNicknames.digitTail(n)).as(style + " " + n).isFalse();
                assertThat(n.length()).isBetween(1, 8);
            }
        }
        assertThat(AgentNicknames.candidates(10, new Random(3), List.of())).noneMatch(AgentNicknames::digitTail);
    }
}
