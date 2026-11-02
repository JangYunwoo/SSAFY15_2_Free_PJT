package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Random;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import tools.jackson.databind.json.JsonMapper;

/** 섬 주민과 같이 하는 배틀 연습 경기 (docs/designs/npc-play-friends.md 3): 첫 봇이 그 주민 이름 */
class BattleCompanionBotTest {

    BattleMatch room(String companion) {
        BattleMatch r = new BattleMatch(1000, new Random(7));
        UUID id = UUID.randomUUID();
        r.join(id, "tester", new JsonMapper().readTree("{}"), null, 1000);
        r.addPracticeBots(1000, companion);
        return r;
    }

    @Test
    @DisplayName("주민 이름이 있으면 첫 봇 하나만 그 이름 · 나머지 6명은 연습봇 · 모두 봇")
    void namesOneBot() {
        BattleMatch r = room("강도현");
        assertThat(r.players.values().stream().filter(p -> p.bot).count()).isEqualTo(7);
        assertThat(r.players.values().stream().filter(p -> p.bot && p.name.equals("강도현")).count()).isEqualTo(1);
        assertThat(r.players.values().stream().filter(p -> p.bot && p.name.startsWith("[BOT] 연습봇")).count()).isEqualTo(6);
        assertThat(r.practice).isTrue();
    }

    @Test
    @DisplayName("이름이 없거나 이상하면(기호 · 너무 김 · [BOT] 흉내) 기존처럼 연습봇 7명")
    void ignoresOddNames() {
        for (String odd : new String[] { null, "", "<script>", "아주아주아주아주아주긴이름입니다", "[BOT] 연습봇 9" }) {
            BattleMatch r = room(odd);
            assertThat(r.players.values().stream().filter(p -> p.bot && p.name.startsWith("[BOT] 연습봇")).count()).as(String.valueOf(odd)).isEqualTo(7);
        }
        assertThat(BattleMatch.companionName(" 하진욱 ")).isEqualTo("하진욱");
    }
}
