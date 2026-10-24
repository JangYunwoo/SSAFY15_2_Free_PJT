package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.mvp.ApiProblem;

import tools.jackson.databind.json.JsonMapper;

/** 내 화면 주민 꾸미기 (설계 14-3) — DB 없이 도는 규칙: 별명 다듬기 · 캐릭터 탈것 판별 · 처음 별명 반응 */
class NpcLooksTest {

    static final JsonMapper JSON = JsonMapper.builder().build();

    @Test
    @DisplayName("별명: 앞뒤 공백을 떼고 1~12자 · 빈 글은 null · 13자 · 줄바꿈 · 중괄호 · 세계관 막음 말은 400")
    void nickname() {
        assertThat(NpcLooks.nickname("  콩이  ")).isEqualTo("콩이");
        assertThat(NpcLooks.nickname("   ")).isNull();
        assertThat(NpcLooks.nickname(null)).isNull();
        assertThat(NpcLooks.nickname("가나다라마바사아자차카타")).hasSize(12);
        assertThat(NpcLooks.nickname("🐶멍멍")).isEqualTo("🐶멍멍"); // 이모지는 한 글자로 센다
        for (String bad : new String[] {"가나다라마바사아자차카타파", "콩\n이", "{name}", "AI 친구", "인공지능이"}) {
            assertThatThrownBy(() -> NpcLooks.nickname(bad)).as(bad).isInstanceOf(ApiProblem.class)
                    .extracting(e -> ((ApiProblem) e).code()).isEqualTo("INVALID_NPC_NICKNAME");
        }
    }

    @Test
    @DisplayName("주민 몸: 앞모습 캐릭터(version 2 · inflate · front)만 — 옆모습 · 자동차 차체 · 옛 압출은 아님")
    void character() {
        assertThat(NpcLooks.character(JSON.readTree("{\"version\":2,\"kind\":\"inflate\",\"view\":\"front\"}"))).isTrue();
        assertThat(NpcLooks.character(JSON.readTree("{\"version\":2,\"kind\":\"inflate\",\"view\":\"side\"}"))).isFalse();
        assertThat(NpcLooks.character(JSON.readTree("{\"version\":2,\"kind\":\"chassis\",\"view\":\"front\"}"))).isFalse();
        assertThat(NpcLooks.character(JSON.readTree("{\"version\":1}"))).isFalse();
        assertThat(NpcLooks.character(null)).isFalse();
    }

    @Test
    @DisplayName("처음 별명 반응: 16명 모두 자기 말투 한 줄 · 별명이 들어가고 자리표시가 안 남음")
    void reaction() {
        for (String code : NpcPeople.CODES) {
            NpcLooks.Reaction r = NpcLooks.reaction(code, "콩이");
            assertThat(r.speech()).as(code).contains("콩이").doesNotContain("{");
            assertThat(NpcChatService.EMOTIONS).contains(r.emotion());
        }
        assertThat(NpcLooks.reaction("rangi", "콩이").speech()).isNotEqualTo(NpcLooks.reaction("mongsil", "콩이").speech());
    }
}
