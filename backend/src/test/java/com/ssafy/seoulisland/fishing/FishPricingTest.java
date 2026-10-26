package com.ssafy.seoulisland.fishing;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.math.BigDecimal;
import org.junit.jupiter.api.Test;

class FishPricingTest {
    @Test
    void everyCentimeterChangesMinnowPrice() {
        for (int cm = 5; cm <= 9; cm++) {
            assertEquals(5 + cm * 2L, FishPricing.price(5, cm, new BigDecimal("0.50")));
        }
    }

    @Test
    void roundsLengthBonusToNearestBell() {
        assertEquals(93, FishPricing.price(30, 25, new BigDecimal("0.40")));
        assertEquals(143, FishPricing.price(30, 45, new BigDecimal("0.40")));
    }

    @Test
    void rejectsInvalidConfiguration() {
        assertThrows(IllegalArgumentException.class, () -> FishPricing.price(10, 6, BigDecimal.ZERO));
        assertThrows(IllegalArgumentException.class, () -> FishPricing.price(10, 0, BigDecimal.ONE));
    }
}
