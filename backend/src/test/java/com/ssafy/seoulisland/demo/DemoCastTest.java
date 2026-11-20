package com.ssafy.seoulisland.demo;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.simple.JdbcClient;

/** 게임 대기실 고정 3인 (나현 · 현민 · 종빈) */
class DemoCastTest {
    final JdbcClient db = mock(JdbcClient.class, RETURNS_DEEP_STUBS);

    @Test void nahyunThenHyunminThenJongbinWithStableIds() {
        UUID nahyun = UUID.randomUUID();
        when(db.sql(anyString()).param(any()).query(UUID.class).optional()).thenReturn(Optional.of(nahyun));
        var cast = DemoCast.members(db);
        assertThat(cast).extracting(DemoCast.Member::name).containsExactly("나현", "현민", "종빈");
        assertThat(cast.get(0).id()).isEqualTo(nahyun);
        assertThat(cast.get(1).id()).isEqualTo(DemoCast.npcId("hyunmin")).isEqualTo(DemoCast.npcId("hyunmin"));
        assertThat(DemoCast.npcId("hyunmin")).isNotEqualTo(DemoCast.npcId("jongbin"));
        assertThat(DemoCast.find(cast, DemoCast.npcId("jongbin"))).map(DemoCast.Member::lookNickname).contains("따서갚는다니까");
    }
    @Test void withoutNahyunsAccountOnlyTheTwoRemain() {
        when(db.sql(anyString()).param(any()).query(UUID.class).optional()).thenReturn(Optional.empty());
        assertThat(DemoCast.members(db)).extracting(DemoCast.Member::name).containsExactly("현민", "종빈");
    }
    @Test void pinnedRowsLookLikeOtherResidentsWithoutADistance() {
        var m = new DemoCast.Member(UUID.randomUUID(), "현민", "hyunmin", "사토루");
        assertThat(DemoCast.pinnedRow(m, false)).containsEntry("state", "available").containsEntry("pinned", true).containsEntry("distance", null);
        assertThat(DemoCast.pinnedRow(m, true)).containsEntry("state", "invited");
    }
    @Test void aMissingLookIsTheGameDefault() {
        var customization = mock(com.ssafy.seoulisland.mvp.CustomizationService.class);
        when(db.sql(anyString()).param(any()).query(UUID.class).optional()).thenReturn(Optional.empty());
        assertThat(DemoCast.look(db, customization, new DemoCast.Member(UUID.randomUUID(), "현민", "hyunmin", "사토루"))).isNull();
        assertThat(DemoCast.look(db, customization, new DemoCast.Member(UUID.randomUUID(), "나현", "nahyun", null))).isNull();
        assertThat(DemoCast.look(db, null, "사토루")).isNull();
    }
}
