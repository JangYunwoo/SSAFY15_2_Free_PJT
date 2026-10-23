package com.ssafy.seoulisland.admin.session;

import java.util.Locale;
import java.util.regex.Pattern;

/**
 * 섬 장소 문자열을 통계용으로 나눈다: {@code shop:casino} → (SHOP, casino), {@code world} → (WORLD, null).
 * 콘텐츠별 체류 시간은 kind(어떤 종류) · ref(어느 가게 · 게임) 로 묶어 센다.
 */
record Place(String kind, String ref) {

    private static final Pattern KIND = Pattern.compile("[a-z]{1,16}");

    static Place of(String place) {
        if (place == null || place.isBlank()) {
            return new Place("WORLD", null);
        }
        int colon = place.indexOf(':');
        String kind = colon < 0 ? place : place.substring(0, colon);
        if (!KIND.matcher(kind).matches()) {
            return new Place("OTHER", null);
        }
        String ref = colon < 0 ? null : place.substring(colon + 1);
        if (ref != null && (ref.isEmpty() || ref.length() > 64)) {
            ref = ref.isEmpty() ? null : ref.substring(0, 64);
        }
        return new Place(kind.toUpperCase(Locale.ROOT), ref);
    }
}
