package com.ssafy.seoulisland.npc;

import static com.ssafy.seoulisland.npc.NpcChatServiceTest.island;
import static com.ssafy.seoulisland.npc.NpcChatServiceTest.reply;
import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.npc.NpcChatService.GreetReply;
import com.ssafy.seoulisland.npc.NpcChatServiceTest.FakeLlm;
import com.ssafy.seoulisland.npc.NpcChatServiceTest.FakeMemory;
import com.ssafy.seoulisland.npc.NpcChatServiceTest.FakeStage;

/** 6인방이 먼저 말 걸기 (설계 docs/designs/npc-play-friends.md 1) */
class NpcGreetTest {

    static final List<String> SIX = NpcSixOnlyLlmTest.SIX;

    record Setup(NpcChatService service, FakeMemory memory, FakeLlm llm) {
    }

    static Setup setup() {
        FakeMemory memory = new FakeMemory();
        FakeLlm llm = new FakeLlm(m -> reply("happy", "none", "", "응."));
        return new Setup(NpcChatServiceTest.service(llm, true, 1000, new FakeStage(), memory), memory, llm);
    }

    static PlayerPrincipal player() {
        return new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "지수");
    }

    /** 지금 깨어 있는 6인방 (자는 칸이면 먼저 말 걸지 않으므로) */
    static List<String> awake(NpcChatService s) {
        return SIX.stream().filter(c -> !"sleep".equals(s.state().now(c).tag("doing"))).toList();
    }

    @Test
    @DisplayName("깨어 있는 6인방은 노트 인사로 먼저 말 건다 · GPU(LLM) 를 안 부른다 · 대화 기록에 주민 줄로 남는다")
    void greets() {
        Setup t = setup();
        List<String> awake = awake(t.service());
        assertThat(awake).as("섬 저녁 7시엔 누군가 깨어 있다").isNotEmpty();
        for (String code : awake) {
            t.memory().now = t.memory().now.plus(NpcChatService.GREET_SAME); // 앞 주민의 1분 제한을 넘긴다
            PlayerPrincipal me = player();
            GreetReply r = t.service().greet(me, code);
            assertThat(r.speech()).as(code).isNotBlank().doesNotContain("{");
            assertThat(t.service().dialog(me.playerId(), code)).as(code).extracting(NpcChatService.Turn::who).containsExactly("npc");
        }
        assertThat(t.llm().calls).isEmpty();
    }

    @Test
    @DisplayName("시간 제한: 같은 주민 3분 · 다른 주민이라도 1분 안엔 조용 · 지나면 다시")
    void limits() {
        Setup t = setup();
        List<String> awake = awake(t.service());
        assertThat(awake).hasSizeGreaterThanOrEqualTo(2);
        String a = awake.get(0), b = awake.get(1);
        PlayerPrincipal me = player();
        assertThat(t.service().greet(me, a).speech()).isNotBlank();
        assertThat(t.service().greet(me, a).speech()).as("같은 주민 바로 또").isEmpty();
        assertThat(t.service().greet(me, b).speech()).as("다른 주민도 1분 안엔").isEmpty();
        assertThat(t.service().greet(player(), a).speech()).as("다른 플레이어는 따로").isNotBlank();

        t.memory().now = t.memory().now.plus(NpcChatService.GREET_ANY).plusSeconds(1);
        assertThat(t.service().greet(me, b).speech()).as("1분 지나면 다른 주민").isNotBlank();
        assertThat(t.service().greet(me, a).speech()).as("같은 주민은 아직 3분 안").isEmpty();

        t.memory().now = t.memory().now.plus(NpcChatService.GREET_SAME);
        assertThat(t.service().greet(me, a).speech()).as("3분 지나면 같은 주민도").isNotBlank();
    }

    @Test
    @DisplayName("6인방이 아닌 주민 · 없는 주민 · 자는 주민은 먼저 말 걸지 않는다")
    void quiet() {
        Setup t = setup();
        assertThat(t.service().greet(player(), "rangi").speech()).isEmpty();
        assertThat(t.service().greet(player(), "nobody").speech()).isEmpty();
        t.memory().now = island(2 * 60 + 30); // 섬 새벽 2시 반
        for (String code : SIX) {
            if ("sleep".equals(t.service().state().now(code).tag("doing"))) {
                assertThat(t.service().greet(player(), code).speech()).as(code).isEmpty();
            }
        }
    }

    @Test
    @DisplayName("아직 안 물어본 중요한 일(시험)이 있으면 그걸 묻고, 물어봤다고 기억해 다음엔 안 묻는다")
    void asksPending() {
        Setup t = setup();
        String code = awake(t.service()).get(0);
        PlayerPrincipal me = player();
        t.memory().remember(me.playerId(), code, NpcLifeEvents.detect(NpcIntent.normalize("나 내일 시험 봐")).memory());
        t.memory().now = t.memory().now.plus(Duration.ofHours(2)); // 같은 만남이 아니게
        GreetReply r = t.service().greet(me, code);
        assertThat(r.speech()).contains("시험");
        t.memory().now = t.memory().now.plus(Duration.ofHours(2));
        assertThat(t.service().greet(me, code).speech()).doesNotContain("시험");
    }
}
