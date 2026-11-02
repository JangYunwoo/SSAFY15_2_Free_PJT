package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 6인방 돈 · 집 · 장 (docs/designs/npc-play-friends.md 4) — DB 없는 결정적 계산 */
class NpcLifeWalletTest {

    static final long START = NpcCareer.DATA.startDay();

    @Test
    @DisplayName("6인방 모두 생활비 · 집이 있고, 하루 번 돈은 등수표(1등 120 ~ 8등 30) − 생활비")
    void data() {
        for (String code : NpcSixOnlyLlmTest.SIX) {
            NpcCareer.Person p = NpcCareer.DATA.people().get(code);
            assertThat(p.living()).as(code).isBetween(10, 60);
            assertThat(p.home().name()).as(code).isNotBlank();
            assertThat(p.home().price()).as(code).isBetween(10_000, 100_000);
            NpcCareer.Result r = NpcCareer.day(code, START + 3);
            assertThat(NpcCareer.net(code, START + 3)).isEqualTo(NpcCareer.PAY[r.rank() - 1] - p.living());
        }
    }

    @Test
    @DisplayName("같은 날은 늘 같은 값 · 캐시를 거꾸로 돌려도 처음부터 다시 셈 · 모은 돈은 0 밑으로 안 감")
    void deterministic() {
        long[] a = NpcCareer.wallet("seoa", START + 400);
        NpcCareer.wallet("seoa", START + 900);
        long[] b = NpcCareer.wallet("seoa", START + 400);
        assertThat(b).containsExactly(a);
        long saved = 0;
        long bought = -1;
        for (long d = START; d <= START + 400; d++) {
            saved = Math.max(0, saved + NpcCareer.net("seoa", d));
            if (bought < 0 && saved >= NpcCareer.DATA.people().get("seoa").home().price()) {
                bought = d;
                saved -= NpcCareer.DATA.people().get("seoa").home().price();
            }
        }
        assertThat(a[1]).isEqualTo(saved).isNotNegative();
        assertThat(a[2]).isEqualTo(bought);
    }

    @Test
    @DisplayName("장: 처음엔 섬 적응 → 집값 30% 모으면 내 집 마련 → 사면 집들이 · 산 다음 날 상황 줄은 '어제 드디어 계약'")
    void chapters() {
        assertThat(NpcCareer.life("woojoo", START, 1).chapter()).isEqualTo(1);
        assertThat(NpcCareer.life("woojoo", START, NpcCareer.SETTLED_LEVEL).chapter()).isEqualTo(2);
        // 집을 산 날을 찾는다 (넉넉히 섬 2000일 = 실제 3주 남짓)
        long[] w = NpcCareer.wallet("woojoo", START + 2000);
        assertThat(w[2]).as("우주는 실제 3주 안에 집을 산다").isGreaterThan(START);
        long bought = w[2];
        NpcCareer.Life before = NpcCareer.life("woojoo", bought, 1);
        assertThat(before.owned()).isFalse();
        assertThat(before.chapter()).isEqualTo(3);
        assertThat(before.line(bought)).contains("한강 보이는 작은 집", "모으는 중");
        NpcCareer.Life after = NpcCareer.life("woojoo", bought + 1, 1);
        assertThat(after.owned()).isTrue();
        assertThat(after.chapter()).isEqualTo(4);
        assertThat(after.percent()).isEqualTo(100);
        assertThat(after.line(bought + 1)).contains("어제 드디어", "계약");
        assertThat(NpcCareer.life("woojoo", bought + 5, 1).line(bought + 5)).contains("살고 있음");
        assertThat(after.toMap()).containsEntry("owned", true).containsEntry("chapterTitle", "집들이");
    }

    @Test
    @DisplayName("6인방이 아니면 돈 · 집이 없다")
    void onlySix() {
        assertThat(NpcCareer.life("rangi", START + 10, 1)).isNull();
        assertThat(NpcCareer.progress("seohyun", START + 10).life()).isNotNull();
    }
}
