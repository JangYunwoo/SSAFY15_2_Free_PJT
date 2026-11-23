package com.ssafy.seoulisland.demo;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.simple.JdbcClient;

/** 게임 대기실 고정 3인 (나현 · 현민 · 다영) */
class DemoCastTest {
    final JdbcClient db = mock(JdbcClient.class, RETURNS_DEEP_STUBS);

    @Test void nahyunThenHyunminThenJongbinWithStableIds() {
        UUID nahyun = UUID.randomUUID();
        when(db.sql(anyString()).param(any()).query(UUID.class).optional()).thenReturn(Optional.of(nahyun));
        var cast = DemoCast.members(db);
        assertThat(cast).extracting(DemoCast.Member::name).containsExactly("나현", "현민", "다영");
        assertThat(cast.get(0).id()).isEqualTo(nahyun);
        assertThat(cast.get(1).id()).isEqualTo(DemoCast.npcId("hyunmin")).isEqualTo(DemoCast.npcId("hyunmin"));
        assertThat(DemoCast.npcId("hyunmin")).isNotEqualTo(DemoCast.npcId("jongbin"));
        assertThat(DemoCast.find(cast, DemoCast.npcId("jongbin"))).map(DemoCast.Member::lookNickname).contains(DemoCast.DAYOUNG_LOOK);
    }
    @Test void withoutNahyunsAccountOnlyTheTwoRemain() {
        when(db.sql(anyString()).param(any()).query(UUID.class).optional()).thenReturn(Optional.empty());
        assertThat(DemoCast.members(db)).extracting(DemoCast.Member::name).containsExactly("현민", "다영");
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
    @Test void dayoungWearsTheFixedOutfitOverHerCurrentClothes() throws Exception {
        var json = tools.jackson.databind.json.JsonMapper.builder().build();
        var now = json.readTree("""
                {"type":"human","skin":"#8a5a3c","hair":"#5a3a22","mouth":"teeth","hairStyle":"short","eyes":"round",
                 "hat":"cap_propeller_rainbow","top":"tee_charcoal","faceAcc":"glasses_red","print":"abc","drawnHair":"x"}""");
        var dressed = DemoCast.dress(now, DemoCast.OUTFITS.get(DemoCast.DAYOUNG_LOOK));
        assertThat(dressed.path("skin").asText()).as("skin is fixed to the game brown").isEqualTo("#d9a273");
        assertThat(dressed.path("hair").asText()).isEqualTo("#5a3a22");
        assertThat(dressed.path("mouth").asText()).isEqualTo("teeth");
        assertThat(dressed.path("hat").asText()).isEqualTo("bow_white_big");
        assertThat(dressed.path("outer").asText()).isEqualTo("zipup_hotpink_half");
        assertThat(dressed.path("hairStyle").asText()).isEqualTo("buns");
        assertThat(dressed.path("eyes").asText()).isEqualTo("wink");
        assertThat(dressed.path("top").asText()).as("yellow default tee → pink striped halter").isEqualTo("halter_pinkstripe");
        assertThat(dressed.has("faceAcc") || dressed.has("print") || dressed.has("drawnHair")).isFalse();
        assertThat(now.path("hat").asText()).as("the player's own look is untouched").isEqualTo("cap_propeller_rainbow");
        assertThat(DemoCast.dress(now, null)).isSameAs(now);
    }
    @Test void aPlayerLookWithoutShirtIsStillDrawable() throws Exception {
        var json = tools.jackson.databind.json.JsonMapper.builder().build();
        var noShirt = json.readTree("""
                {"skin":"#ffdcbf","hair":"#222222","top":"tee_charcoal","bottom":"jeans_blue"}""");
        var out = DemoCast.drawable(noShirt);
        assertThat(out.path("type").asText()).isEqualTo("human");
        assertThat(out.path("shirt").isString()).as("the screen drops a look without shirt").isTrue();
        assertThat(out.path("top").asText()).as("worn clothes kept").isEqualTo("tee_charcoal");
        var ok = json.readTree("""
                {"type":"human","shirt":"#ff0000","top":"tee_charcoal"}""");
        assertThat(DemoCast.drawable(ok)).isSameAs(ok);
        assertThat(DemoCast.drawable(null)).isNull();
    }
    @Test void everyFixedOutfitItemIsSoldAndItsPatchMatches() throws Exception {
        var catalog = new com.ssafy.seoulisland.mvp.CustomizationCatalog(tools.jackson.databind.json.JsonMapper.builder().build());
        var outfit = DemoCast.OUTFITS.get(DemoCast.DAYOUNG_LOOK);
        for (var e : outfit.entrySet()) {
            if (!e.getValue().contains("_")) continue; // 생김새 값 (hairStyle · eyes · cheek)
            var item = catalog.item(e.getValue());
            item.path("patch").properties().forEach(p -> assertThat(outfit).containsEntry(p.getKey(), p.getValue().asText()));
        }
    }
    @Test void dayoungIsDressedEvenWhenHerPlayerLookCannotBeRead() {
        var customization = mock(com.ssafy.seoulisland.mvp.CustomizationService.class);
        when(db.sql(anyString()).param(any()).query(UUID.class).optional()).thenReturn(Optional.empty());
        for (var c : Arrays.asList(customization, null)) {
            var look = DemoCast.look(db, c, DemoCast.DAYOUNG_LOOK);
            assertThat(look.path("type").asText()).isEqualTo("human");
            assertThat(look.path("shirt").isString()).as("the screen drops a look without shirt").isTrue();
            assertThat(look.path("outer").asText()).isEqualTo("zipup_hotpink_half");
            assertThat(look.path("hat").asText()).isEqualTo("bow_white_big");
            assertThat(look.path("hairStyle").asText()).isEqualTo("buns");
        }
        when(db.sql(anyString()).param(any()).query(UUID.class).optional()).thenThrow(new RuntimeException("db down"));
        assertThat(DemoCast.look(db, customization, DemoCast.DAYOUNG_LOOK).path("outer").asText()).isEqualTo("zipup_hotpink_half");
    }
}
