package com.ssafy.seoulisland.notice;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.notice.NewShopItemsNotice.Item;

/** 🛍️ 새 물건 공지 글: 가게 이름 붙이기 (DB 없이) */
class NewShopItemsTextTest {

    private static Item item(String shop, String name) { return new Item("x", shop, name, name); }

    @Test
    @DisplayName("customization.json kind 로 파는 가게를 고른다")
    void 가게_고르기() {
        assertThat(NewShopItemsNotice.outfitShop("hair")).isEqualTo("미용실");
        assertThat(NewShopItemsNotice.outfitShop("face")).isEqualTo("성형외과");
        assertThat(NewShopItemsNotice.outfitShop("top")).isEqualTo("옷가게");
    }

    @Test
    @DisplayName("가게가 하나면 그 가게 이름으로, 여럿이면 '상점' 으로 제목을 쓴다")
    void 제목() {
        assertThat(NewShopItemsNotice.title(List.of(item("옷가게", "곰돌이 귀 후드")))).isEqualTo("옷가게에 새 물건이 들어왔어요");
        assertThat(NewShopItemsNotice.title(List.of(item("부동산", "한강뷰 아파트")))).isEqualTo("부동산에 새 매물이 나왔어요");
        assertThat(NewShopItemsNotice.title(List.of(item("옷가게", "a"), item("미용실", "b")))).isEqualTo("상점에 새 물건이 들어왔어요");
    }

    @Test
    @DisplayName("본문은 가게별로 묶고, 이름이 많으면 '외 N개'")
    void 본문() {
        assertThat(NewShopItemsNotice.body(List.of(item("옷가게", "후드"), item("옷가게", "원피스"), item("미용실", "긴 머리"))))
                .isEqualTo("옷가게: 후드, 원피스 · 미용실: 긴 머리");
        List<Item> many = List.of(item("농장 상점", "1"), item("농장 상점", "2"), item("농장 상점", "3"), item("농장 상점", "4"),
                item("농장 상점", "5"), item("농장 상점", "6"), item("농장 상점", "7"), item("농장 상점", "8"));
        assertThat(NewShopItemsNotice.body(many)).isEqualTo("농장 상점: 1, 2, 3, 4, 5, 6 외 2개");
    }
}
