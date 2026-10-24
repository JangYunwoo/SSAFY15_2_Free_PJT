package com.ssafy.seoulisland.admin.session;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class PlaceTest {

    @Test
    void 장소_나누기() {
        assertThat(Place.of("world")).isEqualTo(new Place("WORLD", null));
        assertThat(Place.of("shop:casino")).isEqualTo(new Place("SHOP", "casino"));
        assertThat(Place.of("mini:kart_1")).isEqualTo(new Place("MINI", "kart_1"));
        assertThat(Place.of("space:7d5e4c3b-1a2b-4c5d-8e9f-0a1b2c3d4e5f").kind()).isEqualTo("SPACE");
        assertThat(Place.of(null)).isEqualTo(new Place("WORLD", null));
        assertThat(Place.of("Bad Kind:x").kind()).isEqualTo("OTHER");
        assertThat(Place.of("shop:").ref()).isNull();
        assertThat(Place.of("mini:" + "a".repeat(80)).ref()).hasSize(64);
    }
}
