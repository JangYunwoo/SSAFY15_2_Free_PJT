package com.ssafy.seoulisland.quest;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.EnumSet;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.random.RandomGenerator;

import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.quest.LetterCatalog.Done;
import com.ssafy.seoulisland.quest.LetterCatalog.Letter;

/** 편지 목록 자체의 규칙 (DB 없이): 보상은 30~500 냥 범위 · 코드 · 증거 종류가 겹치지 않음 */
class LetterCatalogTest {
    @Test
    void everyRewardRangeIsBetween30And500AndRollsStayInside() {
        for (Letter l : LetterCatalog.LETTERS) {
            assertThat(l.rewardMin()).as(l.code()).isBetween(30, 500);
            assertThat(l.rewardMax()).as(l.code()).isBetween(l.rewardMin(), 500);
            assertThat(l.rollReward(fixed(0))).as(l.code() + " 최소").isEqualTo(l.rewardMin());
            assertThat(l.rollReward(fixed(Integer.MAX_VALUE))).as(l.code() + " 최대").isLessThanOrEqualTo(l.rewardMax());
        }
        Letter l = LetterCatalog.find("NIGHT_VIEW").orElseThrow();
        assertThat(l.rollReward(fixed(0))).isEqualTo(30);
        assertThat(l.rollReward(fixed((l.rewardMax() - l.rewardMin()) / 5))).as("범위의 맨 위까지 나옴").isEqualTo(60);
    }

    @Test
    void aRangeOutsideThirtyToFiveHundredIsRefused() {
        assertThatThrownBy(() -> new Letter("X", "s", "f", LetterCatalog.Category.FISH, "t", "t", "b", "a", Done.COFFEE, false, 29, 100, 0))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> new Letter("X", "s", "f", LetterCatalog.Category.FISH, "t", "t", "b", "a", Done.COFFEE, false, 100, 501, 0))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> new Letter("X", "s", "f", LetterCatalog.Category.FISH, "t", "t", "b", "a", Done.COFFEE, false, 200, 100, 0))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void codesAreUniqueFitTheColumnAndEveryEvidenceKindIsUsed() {
        Set<String> codes = new HashSet<>();
        Set<Done> used = EnumSet.noneOf(Done.class);
        for (Letter l : LetterCatalog.LETTERS) {
            assertThat(codes.add(l.code())).as("코드 겹침 " + l.code()).isTrue();
            assertThat(l.code().length()).as("npc_letters.code 는 40자까지").isLessThanOrEqualTo(40);
            assertThat(l.task()).isNotBlank();
            assertThat(l.body()).isNotBlank();
            assertThat(l.action()).as("[가 보기] 길 안내 종류").isNotBlank();
            used.add(l.done());
        }
        assertThat(used).as("편지마다 증거 종류가 하나씩").containsExactlyInAnyOrderElementsOf(EnumSet.allOf(Done.class));
    }

    @Test
    void onlyThreeStarterLettersAndTheBankLetterWaitsForMoney() {
        List<String> starters = LetterCatalog.LETTERS.stream().filter(Letter::starter).map(Letter::code).toList();
        assertThat(starters).containsExactly("FISH_THREE", "NIGHT_VIEW", "LICENSE");
        assertThat(LetterCatalog.LETTERS.stream().filter(l -> l.minBalance() > 0).map(Letter::code)).containsExactly("BANK_VISIT");
        assertThat(LetterCatalog.find("BANK_VISIT").orElseThrow().minBalance()).isEqualTo(3000);
    }

    private static RandomGenerator fixed(int value) {
        return new RandomGenerator() {
            @Override public long nextLong() { return value; }
            @Override public int nextInt(int bound) { return Math.min(value, bound - 1); }
        };
    }
}
