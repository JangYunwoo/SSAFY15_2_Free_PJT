package com.ssafy.seoulisland.ops.role;

import java.util.Locale;

/**
 * 서버 역할 (1번 작업 3단계). 같은 JAR 를 {@code APP_ROLES} 로 나눠 띄운다.
 *
 * <ul>
 *   <li>{@link #MAIN}: 로그인 · 지갑 · 상점 · 섬 · NPC · 관리자 · 예약 작업 (그 밖의 모든 경로)</li>
 *   <li>{@link #ARENA}: 축구 · 서바이벌 · 배틀로얄 · 오리배 방</li>
 *   <li>{@link #RACING}: 카트 방 · 레이싱 멀티플레이 방</li>
 * </ul>
 */
public enum AppRole {
    MAIN, ARENA, RACING;

    public String id() {
        return name().toLowerCase(Locale.ROOT);
    }

    public static AppRole of(String raw) {
        String v = raw == null ? "" : raw.trim().toUpperCase(Locale.ROOT);
        try {
            return valueOf(v);
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException("알 수 없는 APP_ROLES 값: '" + raw + "' (main | arena | racing)");
        }
    }
}
