package com.ssafy.seoulisland.island;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/** 같이 타기 사이 규칙 (3묶음 7번 · 13-a) */
class FriendCheckRuleTest {

    @Test
    void humansNeedFriendshipAsBefore() {
        assertThat(FriendCheck.allowed(false, false, () -> true, () -> true, () -> true)).isTrue();
        assertThat(FriendCheck.allowed(false, false, () -> false, () -> true, () -> true)).as("사람끼리는 대화 동승 규칙이 없다").isFalse();
    }

    @Test
    void aResidentRidesWithAPersonWithoutFriendshipOnlyInsideTheConversationRide() {
        assertThat(FriendCheck.allowed(false, true, () -> false, () -> false, () -> true)).isTrue();
        assertThat(FriendCheck.allowed(true, false, () -> false, () -> false, () -> true)).isTrue();
        assertThat(FriendCheck.allowed(false, true, () -> false, () -> true, () -> false)).as("동행이 없으면 안 됨").isFalse();
        assertThat(FriendCheck.allowed(false, true, () -> true, () -> false, () -> false)).as("친구면 예전처럼").isTrue();
    }

    @Test
    void residentsRideTogetherOnlyWhenTheyKnowEachOtherNeverByTheFriendList() {
        assertThat(FriendCheck.allowed(true, true, () -> true, () -> false, () -> true)).as("AI끼리 친구 행은 보지 않는다").isFalse();
        assertThat(FriendCheck.allowed(true, true, () -> false, () -> true, () -> false)).as("같이 논 기록이 있으면 아는 사이").isTrue();
    }
}
