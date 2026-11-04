package com.ssafy.seoulisland.story;

import java.util.UUID;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;

/**
 * 메인 스토리 진행으로 여는 이동 · 차고 잠금 (스냅샷 {@code unlockedContent} 의 AUTO_MOVE · GARAGE).
 *
 * <ul>
 *   <li>차고 · 기본 차(GARAGE): 2단계 '첫 자동차'의 두 발 레이스를 마친 뒤부터 (두 발 레이스 동안은 잠김)</li>
 *   <li>자동 이동(AUTO_MOVE): 2단계에서 정면 · 측면으로 첫 자동차를 완성하면 (일반전 · 아이템전부터)</li>
 * </ul>
 * 모두 열림: 메인 스토리 꺼짐 · 참가하지 않은 계정 · 관리자 · 메인 스토리 전 계정({@link ContentTierGate#everythingUnlocked}).
 */
@Service
public class StoryAccessGate {
    public static final String AUTO_MOVE = "AUTO_MOVE";
    public static final String GARAGE = "GARAGE";
    public static final String GARAGE_LOCK_MESSAGE = "2단계 '첫 자동차'에서 두 발 레이스를 마치면 차고가 열려요.";

    private final JdbcClient db;
    private final StoryFeatureProperties features;
    private final ContentTierGate tiers;
    private final boolean garageEnforced;

    public StoryAccessGate(JdbcClient db, StoryFeatureProperties features, ContentTierGate tiers,
            @Value("${app.story.garage-gate:true}") boolean garageEnforced) {
        this.db = db;
        this.features = features;
        this.tiers = tiers;
        this.garageEnforced = garageEnforced;
    }

    /** 2단계에서 첫 자동차를 만든 뒤(일반전 · 아이템전)부터 열린다. */
    public static boolean autoMoveOpen(int chapter, String step, String status) {
        if ("COMPLETED".equals(status) || chapter >= 3) return true;
        return chapter == 2 && ("COMPLETE_FIRST_RACE".equals(step) || "COMPLETE_ITEM_RACE".equals(step));
    }

    public static boolean garageOpen(int chapter, String step, String status) {
        if ("COMPLETED".equals(status) || chapter >= 3) return true;
        return chapter == 2 && !"WALKING_CHALLENGE".equals(step);
    }

    public boolean requiresStarterVehicleTwoViews(UUID playerId) {
        if (!features.mainStory()) return false;
        return db.sql("""
                SELECT EXISTS(SELECT 1 FROM main_story_progress
                 WHERE player_id=? AND status='ACTIVE' AND current_chapter=2 AND current_step='CREATE_STARTER_VEHICLE')
                """).param(playerId).query(Boolean.class).single();
    }

    /** 기본 차 받기 등 차고 기능: 2단계 두 발 레이스를 마치기 전이면 거절한다. */
    public void requireGarage(UUID playerId) {
        if (!garageEnforced || !features.mainStory()) return;
        Progress p = db.sql("SELECT current_chapter,current_step,status FROM main_story_progress WHERE player_id=?")
                .param(playerId).query((rs, n) -> new Progress(rs.getInt(1), rs.getString(2), rs.getString(3)))
                .optional().orElse(null);
        if (p == null || garageOpen(p.chapter(), p.step(), p.status())) return; // 참가하지 않은 계정은 예전처럼
        if (tiers.everythingUnlocked(playerId)) return;
        if (ownsF1(playerId)) return;
        throw ApiV1Exception.detailed(ErrorCode.INVALID_STATE_TRANSITION, GARAGE_LOCK_MESSAGE, "reason", "STORY_GARAGE_LOCKED");
    }

    private boolean ownsF1(UUID playerId) {
        return db.sql("""
                SELECT EXISTS(SELECT 1 FROM owned_assets a JOIN vehicle_instances vi ON vi.owned_asset_id=a.id
                               WHERE a.owner_player_id=? AND a.asset_type='VEHICLE'
                                 AND a.lifecycle_status='ACTIVE' AND vi.model_code='racing-f1')
                """).param(playerId).query(Boolean.class).single();
    }

    private record Progress(int chapter, String step, String status) {}
}
