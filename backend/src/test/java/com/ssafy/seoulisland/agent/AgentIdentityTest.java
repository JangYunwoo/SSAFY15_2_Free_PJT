package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.mvp.ApiProblem;

/** 다양한 정체성: 닉네임 · 언어 프로필 · 답할 언어 (로드맵 15단계) */
class AgentIdentityTest {

    @Test
    @DisplayName("정체성 300개: 언어권 · 닉네임 유형이 고루 나오고, 이름은 모두 그릴 수 있는 글자 · 8자 이하 · 금칙어 없음 · 카드 검사 통과")
    void 다양성() {
        Random rng = new Random(7);
        Map<String, Integer> locales = new HashMap<>(), styles = new HashMap<>();
        Set<String> keys = new HashSet<>();
        for (int i = 0; i < 300; i++) {
            Map<String, Object> id = AgentIdentity.draw(rng);
            String nick = AgentIdentity.nickname((String) id.get("nicknameStyle"), (String) id.get("locale"), rng);
            assertThat(nick).hasSizeBetween(1, 8);
            assertThat(AgentIdentity.DISPLAYABLE.matcher(nick).matches()).as(nick).isTrue();
            assertThat(AgentIdentity.banned(nick)).as(nick).isNull();
            Map<String, Object> normalized = AgentIdentity.normalize(id, nick); // 뽑은 값이 서로 모순되지 않는다
            assertThat(normalized).containsAllEntriesOf(id);
            locales.merge((String) id.get("locale"), 1, Integer::sum);
            styles.merge((String) id.get("nicknameStyle"), 1, Integer::sum);
            keys.add(AgentIdentity.key(nick));
        }
        assertThat(locales).containsKeys("ko-KR", "en-US", "ja-JP", "zh-CN");
        assertThat(locales.get("ko-KR")).isBetween(170, 250);
        assertThat(styles).hasSizeGreaterThanOrEqualTo(5);
        assertThat(keys.size()).as("이름 종류").isGreaterThan(150);
    }

    @Test
    @DisplayName("같은 이름 판정: 대소문자 · 공백 · 전각 · 숫자/키릴 비슷한 글자까지")
    void 비교키() {
        assertThat(AgentIdentity.key("Le na")).isEqualTo(AgentIdentity.key("lena"));
        assertThat(AgentIdentity.key("ＬＥＮＡ")).isEqualTo(AgentIdentity.key("lena"));
        assertThat(AgentIdentity.key("Lеna")).isEqualTo(AgentIdentity.key("lena")); // 키릴 е
        assertThat(AgentIdentity.key("N0VA")).isEqualTo(AgentIdentity.key("nova"));
        assertThat(AgentIdentity.key("rnoss")).isEqualTo(AgentIdentity.key("moss"));
        assertThat(AgentIdentity.key("하람")).isNotEqualTo(AgentIdentity.key("하솔"));
    }

    @Test
    @DisplayName("금칙: 운영자처럼 보이는 이름 · 브랜드 · 유명인 · 욕설 (비슷한 글자로 숨겨도)")
    void 금칙() {
        for (String bad : List.of("운영자봇", "GM", "ADM1N", "official1", "faker77", "ｆｕｃｋ", "운영팀", "SamSung", "スタッフ", "管理员"))
            assertThat(AgentIdentity.banned(bad)).as(bad).isNotNull();
        for (String ok : List.of("Lena", "하람", "ハル", "小雨", "pixel42", "Gemma", "구름곰")) assertThat(AgentIdentity.banned(ok)).as(ok).isNull();
        assertThatThrownBy(() -> AgentCardRules.normalize(withNick("GM"))).isInstanceOf(ApiProblem.class).hasMessageContaining("금칙어");
        assertThatThrownBy(() -> AgentCardRules.normalize(withNick("하람😀"))).isInstanceOf(ApiProblem.class);
        assertThat(AgentCardRules.normalize(withNick("ハル"))).containsEntry("nickname", "ハル");
    }

    @Test
    @DisplayName("이름 쏠림: 같은 첫 글자 · 끝 글자 이름이 많으면 거절")
    void 쏠림() {
        List<String> existing = new ArrayList<>(List.of("하람", "하늘람", "하얀람", "도윤", "솔비"));
        assertThat(AgentIdentity.overused("하은람", existing)).isTrue();
        assertThat(AgentIdentity.overused("도솔", existing)).isFalse();
    }

    @Test
    @DisplayName("언어 프로필 검사: 기본 언어는 쓸 수 있는 언어 안 · 한국어 수준과 언어 목록이 맞아야 함 · 옛 카드는 한국어 기본")
    void 프로필검사() {
        assertThat(AgentIdentity.normalize(Map.of(), "하람")).containsEntry("locale", "ko-KR").containsEntry("primaryLanguage", "ko")
                .containsEntry("koreanLevel", "fluent").containsEntry("nicknameStyle", "korean_name").containsEntry("timezone", "Asia/Seoul");
        assertThat(AgentIdentity.normalize(Map.of(), "Lena")).containsEntry("nicknameStyle", "latin_name");
        assertThatThrownBy(() -> AgentIdentity.normalize(Map.of("primaryLanguage", "en", "chatLanguages", List.of("ko")), "Lena"))
                .hasMessageContaining("기본 언어");
        assertThatThrownBy(() -> AgentIdentity.normalize(Map.of("locale", "en-US", "chatLanguages", List.of("en", "ko"), "koreanLevel", "none"), "Lena"))
                .hasMessageContaining("none");
        assertThatThrownBy(() -> AgentIdentity.normalize(Map.of("locale", "fr-FR"), "Lena")).hasMessageContaining("locale");
        assertThatThrownBy(() -> AgentIdentity.normalize(Map.of("timezone", "Mars/Base"), "하람")).hasMessageContaining("timezone");
    }

    @Test
    @DisplayName("답할 언어: 받은 말 언어를 쓸 수 있으면 그 언어 · 못 쓰는 언어면 기본 언어로 되묻기 · 기호만이면 기본 언어")
    void 답할언어() {
        assertThat(AgentIdentity.detect("안녕 ㅋㅋ")).isEqualTo("ko");
        assertThat(AgentIdentity.detect("こんにちは")).isEqualTo("ja");
        assertThat(AgentIdentity.detect("你好")).isEqualTo("zh");
        assertThat(AgentIdentity.detect("hey there")).isEqualTo("en");
        assertThat(AgentIdentity.detect("??")).isEqualTo("unknown");
        assertThat(AgentIdentity.replyLanguage("hey", List.of("ko", "en"), "ko")).containsEntry("reply", "en").containsEntry("supported", true);
        assertThat(AgentIdentity.replyLanguage("hey", List.of("ko"), "ko")).containsEntry("reply", "ko").containsEntry("supported", false);
        assertThat(AgentIdentity.replyLanguage("안녕", List.of("ja", "ko"), "ja")).containsEntry("reply", "ko");
        assertThat(AgentIdentity.replyLanguage("!!", List.of("en"), "en")).containsEntry("reply", "en").containsEntry("supported", true);
    }

    @Test
    @DisplayName("외국어 의도 분류: 영어 · 일본어 · 중국어 짧은 게임 채팅")
    void 외국어의도() {
        assertThat(AgentUtterances.classify("hey!", "Lena", "en")).isEqualTo("GREETING");
        assertThat(AgentUtterances.classify("wyd", "Lena", "en")).isEqualTo("WHAT_DOING");
        assertThat(AgentUtterances.classify("wanna go fishing?", "Lena", "en")).isEqualTo("INVITE");
        assertThat(AgentUtterances.classify("lena", "Lena", "en")).isEqualTo("CALL_NAME");
        assertThat(AgentUtterances.classify("何してる?", "ハル", "ja")).isEqualTo("WHAT_DOING");
        assertThat(AgentUtterances.classify("一緒に釣りしよう", "ハル", "ja")).isEqualTo("INVITE");
        assertThat(AgentUtterances.classify("你好", "小雨", "zh")).isEqualTo("GREETING");
        assertThat(AgentUtterances.classify("你在哪", "小雨", "zh")).isEqualTo("WHERE_ARE_YOU");
        assertThat(AgentUtterances.classify("뭐 해?", "하람", "ko")).isEqualTo("WHAT_DOING");
    }

    private static Map<String, Object> withNick(String nick) {
        Map<String, Object> m = new HashMap<>(AgentCardRulesTest.valid());
        m.put("nickname", nick);
        return m;
    }
}
