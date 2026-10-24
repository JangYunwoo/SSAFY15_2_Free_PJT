package com.ssafy.seoulisland.island;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 섬 공개 번호 · 손님 resumeToken (S1, 설계 A-2) */
class IslandIdsTest {

    final IslandIds ids = new IslandIds("secret-a");

    @Test
    @DisplayName("회원 번호는 같은 비밀이면 프로세스가 달라도 같고, 비밀이 다르면 다르다")
    void 회원_번호() {
        UUID player = UUID.randomUUID();
        assertThat(ids.member(player)).isEqualTo(new IslandIds("secret-a").member(player)).matches("m[0-9a-z]{10}");
        assertThat(new IslandIds("secret-b").member(player)).isNotEqualTo(ids.member(player));
        assertThat(ids.member(UUID.randomUUID())).isNotEqualTo(ids.member(player));
    }

    @Test
    @DisplayName("손님 표: 같은 비밀의 다른 프로세스도 받고, 위조 · 만료 · 다른 브라우저 키는 거절")
    void 손님_표() {
        UUID gk = UUID.randomUUID();
        String id = ids.newGuest();
        long now = 1_000_000;
        String token = ids.guestToken(id, gk, now);

        assertThat(new IslandIds("secret-a").verifyGuest(token, gk, now + 1000)).isEqualTo(id);
        assertThat(ids.verifyGuest(token, null, now)).as("키를 못 보내는 브라우저").isEqualTo(id);
        assertThat(new IslandIds("secret-b").verifyGuest(token, gk, now)).isNull();
        assertThat(ids.verifyGuest(token, UUID.randomUUID(), now)).isNull();
        assertThat(ids.verifyGuest(token, gk, now + IslandIds.GUEST_TOKEN_TTL_MS + 1)).isNull();
        assertThat(ids.verifyGuest(token.substring(0, token.length() - 2) + "AA", gk, now)).isNull();
        assertThat(ids.verifyGuest("garbage", gk, now)).isNull();
        assertThat(ids.verifyGuest(null, gk, now)).isNull();
    }
}
