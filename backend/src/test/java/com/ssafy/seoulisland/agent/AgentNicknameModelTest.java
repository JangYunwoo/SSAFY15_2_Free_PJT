package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Random;
import java.util.Set;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

class AgentNicknameModelTest {

    static final List<String> HUMANS = List.of("따서갚는다니까", "고등어구이", "졸린곰돌이", "밤하늘별빛", "낚시왕김씨", "초코우유", "딸기라떼", "달빛고양이",
            "감자튀김", "새벽감성", "푸른바다", "노을빛", "구름빵", "말랑젤리", "꿀벌이", "햇살가득", "바람소리", "도토리묵", "호떡장수", "붕어빵99",
            "산책중", "한강라면", "코코넛", "찹쌀떡", "우주먼지", "솜사탕7", "별똥별", "달토끼", "봄바람", "여름밤");

    @Test
    @DisplayName("유저 닉네임에서 배운 이름: 한글 · 8자 이하 · 실제 유저와 같거나 한 글자 차이 · 통째 포함은 없고, 50개를 서로 다르게 만든다")
    void 오십개() {
        AgentNicknameModel model = AgentNicknameModel.train(HUMANS);
        assertThat(model).isNotNull();
        Random rng = new Random(11);
        Set<String> taken = new HashSet<>();
        HUMANS.forEach(h -> taken.add(AgentIdentity.key(h)));
        List<String> made = new ArrayList<>();
        for (int i = 0; i < 50; i++) {
            String n = model.generate(rng, taken);
            if (n == null) continue;
            made.add(n);
            AgentNicknameModel.markTaken(taken, n);
        }
        assertThat(made).hasSizeGreaterThanOrEqualTo(35).doesNotHaveDuplicates();
        assertThat(made.stream().map(x -> x.replaceAll("[0-9]+$", "")).distinct().count()).as("숫자만 다른 이름 없음").isEqualTo(made.size());
        for (String n : made) {
            assertThat(n).matches("[가-힣]{2,8}([0-9]{2})?").hasSizeLessThanOrEqualTo(8);
            String core = n.replaceAll("[0-9]+$", "");
            for (String h : HUMANS) {
                String hc = h.replaceAll("[0-9]+$", "");
                assertThat(AgentNicknameModel.editDistance(hc, core)).as(n + " vs " + h).isGreaterThan(1);
                assertThat(AgentNicknameModel.longestCommon(hc, core)).as(n + " vs " + h).isLessThan(4);
            }
        }
    }

    @Test
    @DisplayName("배울 이름이 20개보다 적으면 모델을 만들지 않는다 (규칙 이름으로)")
    void 적으면_없음() {
        assertThat(AgentNicknameModel.train(HUMANS.subList(0, 10))).isNull();
    }
}
