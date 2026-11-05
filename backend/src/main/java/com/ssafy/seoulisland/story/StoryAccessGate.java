package com.ssafy.seoulisland.story;

import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * 스냅샷 {@code unlockedContent} 코드 이름 · 2단계 첫 자동차(정면 · 측면) 판정.
 * 차고 · 자동 이동 등 메인 스토리로 잠그던 콘텐츠는 2026-11-05 부터 처음부터 모두 열림 (MainStoryService.ALL_CONTENT).
 */
@Service
public class StoryAccessGate {
    public static final String AUTO_MOVE = "AUTO_MOVE";
    public static final String GARAGE = "GARAGE";

    private final JdbcClient db;
    private final StoryFeatureProperties features;

    public StoryAccessGate(JdbcClient db, StoryFeatureProperties features) {
        this.db = db;
        this.features = features;
    }

    public boolean requiresStarterVehicleTwoViews(UUID playerId) {
        if (!features.mainStory()) return false;
        return db.sql("""
                SELECT EXISTS(SELECT 1 FROM main_story_progress
                 WHERE player_id=? AND status='ACTIVE' AND current_chapter=2 AND current_step='CREATE_STARTER_VEHICLE')
                """).param(playerId).query(Boolean.class).single();
    }
}
