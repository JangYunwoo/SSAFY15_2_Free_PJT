package com.ssafy.seoulisland.fishing;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * 낚시 기능 플래그 (fishing_flags, 관리자가 켜고 끈다). 5초 동안 메모리에 두고 다시 읽는다.
 *
 * <ul>
 *   <li>{@link #FISHING_V2} — 35종 · 등급 · 구역 확률표 · 서버 입질 시각 · 잡을 때 판매가 저장. 끄면 예전 6종 · v1 공식 낚시.</li>
 *   <li>{@link #FISH_COLLECTION} — 물고기 도감 등록 · 보상 · 도감 화면. 끄면 등록을 멈춘다 (쌓인 기록은 그대로).</li>
 * </ul>
 * {@code BOAT_FISHING} — 배낚시 출항권 · 배 위 낚시. 끄면 출항 · 배 위 던지기를 막는다.
 * 표에 없는 플래그는 꺼진 것으로 본다.
 */
@Component
public class FishingFlags {
    public static final String FISHING_V2 = "FISHING_V2";
    public static final String FISH_COLLECTION = "FISH_COLLECTION";
    public static final String BOAT_FISHING = "BOAT_FISHING";
    private static final long TTL_MS = 5_000;

    private final JdbcClient db;
    private volatile Map<String, Boolean> cache = Map.of();
    private volatile long loadedAt;

    public FishingFlags(JdbcClient db) {
        this.db = db;
    }

    public boolean on(String code) {
        return all().getOrDefault(code, false);
    }

    public Map<String, Boolean> all() {
        long now = System.currentTimeMillis();
        if (now - loadedAt > TTL_MS) {
            Map<String, Boolean> m = new LinkedHashMap<>();
            db.sql("SELECT code,enabled FROM fishing_flags ORDER BY code").query((rs, i) -> m.put(rs.getString(1), rs.getBoolean(2))).list();
            cache = Map.copyOf(m);
            loadedAt = now;
        }
        return cache;
    }

    /** 관리자 변경 (감사 기록은 부르는 쪽). 모르는 플래그는 false. */
    public boolean set(String code, boolean enabled, UUID by) {
        int changed = db.sql("UPDATE fishing_flags SET enabled=?,updated_at=now(),updated_by=? WHERE code=?").params(enabled, by, code).update();
        loadedAt = 0;
        return changed == 1;
    }
}
