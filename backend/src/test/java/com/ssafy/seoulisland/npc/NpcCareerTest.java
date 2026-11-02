package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.time.Instant;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.game.GameCatalog;
import com.ssafy.seoulisland.game.xp.GameMastery;

/**
 * 6인방 경험치 · 레벨 · 미션 (4번 작업 4단계): 결정적 · 레벨 단조 증가 · 랭킹 · 지갑과 분리.
 */
class NpcCareerTest {

    static final List<String> CREW = NpcSixOnlyLlmTest.SIX;
    static final long START = NpcCareer.DATA.startDay();

    @Test
    @DisplayName("AI 주민 16명만 경력이 있고, 미션은 GameCatalog 놀이 · 같은 (주민, 날짜) 는 늘 같은 결과")
    void deterministic() {
        assertThat(NpcCareer.DATA.people().keySet()).containsExactlyInAnyOrderElementsOf(CREW);
        assertThat(NpcCareer.has("rangi")).isFalse();
        assertThat(NpcCareer.day("rangi", START)).isNull();
        assertThat(NpcCareer.progress("rangi", START + 10)).isNull();
        for (String code : CREW) {
            Set<String> games = new HashSet<>();
            for (long d = START; d < START + 40; d++) {
                NpcCareer.Result a = NpcCareer.day(code, d);
                assertThat(a).isEqualTo(NpcCareer.day(code, d));
                assertThat(a.rank()).isBetween(1, NpcCareer.RANKS);
                assertThat(a.xp()).isEqualTo(NpcCareer.RANKS + 1 - a.rank());
                assertThat(GameCatalog.all()).containsKey(a.game());
                games.add(a.game());
            }
            assertThat(games).as(code + " 은 여러 미션을 돌아가며 함").hasSizeGreaterThan(1);
        }
    }

    @Test
    @DisplayName("누적 경험치 = startDay ~ 어제 합 (캐시 · 되감기와 같음) · 레벨은 날이 갈수록 줄지 않음 · 최근 3개는 어제부터")
    void progressMonotonic() {
        for (String code : CREW) {
            assertThat(NpcCareer.progress(code, START).xp()).isZero();
            assertThat(NpcCareer.progress(code, START).recent()).isEmpty();
            int prevXp = -1, prevLevel = 0;
            for (long today = START; today < START + 200; today += 7) {
                NpcCareer.Progress p = NpcCareer.progress(code, today);
                assertThat(p.xp()).isGreaterThanOrEqualTo(prevXp);
                assertThat(p.level()).isGreaterThanOrEqualTo(prevLevel).isEqualTo(GameMastery.level(p.xp()));
                prevXp = p.xp();
                prevLevel = p.level();
            }
            long today = START + 50;
            long sum = 0;
            for (long d = START; d < today; d++) {
                sum += NpcCareer.day(code, d).xp();
            }
            assertThat(NpcCareer.progress(code, today).xp()).as("뒤로 가도 처음부터 다시 셈").isEqualTo((int) sum);
            List<NpcCareer.Result> recent = NpcCareer.progress(code, today).recent();
            assertThat(recent).hasSize(3);
            assertThat(recent.getFirst()).isEqualTo(NpcCareer.yesterday(code, today)).isEqualTo(NpcCareer.day(code, today - 1));
        }
    }

    @Test
    @DisplayName("랭킹 · 지갑과 분리: 저장소 · 서비스를 하나도 들고 있지 않은 순수 계산 (쓰기 호출이 생길 자리가 없음)")
    void notInRankingOrWallet() {
        for (Field f : NpcCareer.class.getDeclaredFields()) {
            assertThat(Modifier.isStatic(f.getModifiers())).as(f.getName()).isTrue();
            String type = f.getType().getName();
            assertThat(type).as(f.getName()).doesNotContain("Repository", "Service", "Jdbc", "Wallet", "Ranking", "Xp");
        }
        assertThat(NpcCareer.class.getDeclaredConstructors()).allMatch(c -> c.getParameterCount() == 0);
        assertThat(NpcCareer.class.isAnnotationPresent(org.springframework.stereotype.Component.class)).isFalse();
    }

    @Test
    @DisplayName("대화 상황 줄에 어제 미션 결과가 사실로 들어감 (6인방만)")
    void sceneLine() {
        NpcState state = new NpcState(java.time.Clock.fixed(Instant.parse("2026-10-31T03:00:00Z"), java.time.ZoneOffset.UTC));
        Instant now = Instant.parse("2026-10-31T03:00:00Z");
        NpcState.Snapshot dohyun = state.now("dohyun");
        String line = new NpcScene().describe(dohyun, 3, now);
        NpcCareer.Result y = NpcCareer.yesterday("dohyun", dohyun.day());
        assertThat(y).isNotNull();
        assertThat(line).contains("어제 한 일: " + y.line());
        assertThat(new NpcScene().describe(state.now("rangi"), 3, now)).doesNotContain("어제 한 일");
    }

    @Test
    @DisplayName("인생 목표 (설계 ai-npc-world S5): AI 없이 하루 결과로 쌓임 — 같은 날은 늘 같음 · 날이 갈수록 줄지 않음 · 단계 4개 · 상황 줄에 사실로")
    void questGrowsWithoutAi() {
        long start = NpcCareer.DATA.startDay();
        for (String code : NpcCareer.DATA.people().keySet()) {
            NpcCareer.Goal g = NpcCareer.DATA.people().get(code).goal();
            assertThat(g).as(code + " 인생 목표").isNotNull();
            assertThat(g.stages()).as(code).hasSize(4);
            NpcCareer.Quest before = NpcCareer.quest(code, start);
            assertThat(before.points()).as(code + " 세기 전").isZero();
            assertThat(before.stage()).isZero();
            int last = -1;
            for (long d = start + 1; d <= start + 400; d += 37) {
                NpcCareer.Quest q = NpcCareer.quest(code, d);
                assertThat(q.points()).as(code + " " + d).isGreaterThanOrEqualTo(last);
                assertThat(q.count()).isBetween(0, g.target());
                assertThat(q.stage()).isBetween(0, 4);
                assertThat(NpcCareer.quest(code, d).points()).as("같은 날은 같은 진행").isEqualTo(q.points());
                last = q.points();
            }
            // 하루 점수: 목표 놀이를 한 날은 등수만큼(1~8), 아니면 1
            for (long d = start; d < start + 30; d++) {
                NpcCareer.Result r = NpcCareer.day(code, d);
                int gain = NpcCareer.gain(code, d);
                assertThat(gain).isEqualTo(g.games().contains(r.game()) ? NpcCareer.RANKS + 1 - r.rank() : 1);
            }
        }
        // 충분히 지나면 이룬다 (이룬 뒤엔 목표 수 그대로 · 마지막 단계)
        String code = NpcCareer.DATA.people().keySet().iterator().next();
        NpcCareer.Quest done = NpcCareer.quest(code, start + NpcCareer.DATA.people().get(code).goal().points() + 1);
        assertThat(done.done()).isTrue();
        assertThat(done.count()).isEqualTo(done.goal().target());
        assertThat(done.stage()).isEqualTo(4);
        assertThat(done.line()).contains("이뤘음");
        assertThat(done.toMap()).containsEntry("done", true).containsEntry("percent", 100);
    }

    @Test
    @DisplayName("인생 목표가 대화 상황 줄 · 수첩 경력 카드에 서버 사실로 들어감 (LLM 이 진행을 지어내지 않게)")
    void questInSceneAndCard() {
        NpcState state = new NpcState(java.time.Clock.fixed(Instant.parse("2026-10-31T03:00:00Z"), java.time.ZoneOffset.UTC));
        Instant now = Instant.parse("2026-10-31T03:00:00Z");
        NpcState.Snapshot dohyun = state.now("dohyun");
        NpcCareer.Quest q = NpcCareer.quest("dohyun", dohyun.day());
        assertThat(new NpcScene().describe(dohyun, 3, now)).contains(q.line());
        assertThat(NpcCareer.progress("dohyun", dohyun.day()).toMap()).containsKey("quest");
        assertThat(q.line()).startsWith("인생 목표: 레이싱 리그 우승 — 지금 ");
    }
}
