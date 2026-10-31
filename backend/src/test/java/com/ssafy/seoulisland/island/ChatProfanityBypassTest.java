package com.ssafy.seoulisland.island;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/**
 * 우회 · 오탐 회귀 (12번 작업 추가할일 3). 표는 docs/chat-moderation.md "우회 · 오탐 표" 와 같다.
 * 새 우회가 보이면 해당 갈래에 넣고, 정상 문장이 막히면 NORMAL 에 넣는다.
 */
class ChatProfanityBypassTest {

    static final Map<String, List<String>> BYPASS = new LinkedHashMap<>();
    static {
        BYPASS.put("띄어쓰기", List.of("시 발", "시  발 놈", "개 새 끼", "f u c k", "병   신"));
        BYPASS.put("반복 문자", List.of("시이이발", "씨이이바알", "시이발", "개애새끼", "fuuuck", "shiiit"));
        BYPASS.put("특수문자", List.of("시~발", "시+발", "시^^발", "씨.발", "병_신", "시#발"));
        BYPASS.put("자모 분리", List.of("ㅅㅣㅂㅏㄹ", "ㅆㅣㅂㅏㄹ", "ㅂㅕㅇㅅㅣㄴ", "ㅅ ㅂ"));
        BYPASS.put("대소문자", List.of("SiBaL", "FuCk", "SHIT", "sibal"));
        BYPASS.put("전각 문자", List.of("ＳＩＢＡＬ", "ｆ ｕ ｃ ｋ", "ｓｈｉｔ"));
        BYPASS.put("이모지 끼우기", List.of("시😀발", "씨🤬발", "병🙂신", "f💥u💥c💥k"));
    }

    static final List<String> NORMAL = List.of(
            "시발점", "시발역에서 만나", "시바견 귀여워", "서울시 발전 계획", "부산시 발표", "인천시 발견", "광주시 발생",
            "대전시 발급", "수박씨 발라 먹어", "가시 발라 줘", "보지 마", "개 새로 샀어", "새끼 고양이", "새끼손가락",
            "강아지 새끼", "씨앗 발아", "기이하다", "오오오 대박", "아아 시원해", "아이 좋아", "신발", "발시렵다", "2024년",
            "개나리", "개미", "미친 듯이 달려", "병원 신경과", "씹다", "18번 출구", "1818", "시즌1 보상", "시인 김소월",
            "기분 좋아 ㅋㅋㅋㅋ", "ㅎㅎㅎ", "class", "cocktail", "Mississippi", "aaa battery", "bookkeeper", "zzz");

    @Test
    void 우회_갈래마다_모두_잡는다() {
        BYPASS.forEach((kind, samples) -> {
            for (String text : samples) {
                var result = ChatProfanity.censor(text);
                assertThat(result.abusive()).as("%s: %s", kind, text).isTrue();
                assertThat(result.censored()).as("%s 원문이 남지 않음: %s", kind, text).contains("**");
            }
        });
    }

    @Test
    void 정상_문장은_막지_않는다_오탐률_0() {
        List<String> blocked = NORMAL.stream().filter(ChatProfanity::contains).toList();
        assertThat(blocked).as("오탐 %d/%d", blocked.size(), NORMAL.size()).isEmpty();
    }

    @Test
    void 이모지_끼운_욕설은_이모지까지_가린다() {
        assertThat(ChatProfanity.censor("너 시😀발 뭐야").censored()).isEqualTo("너 ** 뭐야");
        assertThat(ChatProfanity.censor("서울시 발전 계획 시~발").censored()).isEqualTo("서울시 발전 계획 **");
    }
}
