package com.ssafy.seoulisland.story;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.game.ContentTier;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;

/**
 * 콘텐츠 등급 잠금의 서버 판정 ({@link ContentTiers} 규칙 + 플레이어 상태).
 *
 * <p>모두 열림: 관리자 · 메인 스토리 이전에 만든 계정(기존 자유 이용 그대로) · 스토리에 참가하지 않은 계정.
 * 서버 거절({@link #requirePlayable})은 {@code app.story.features.content-tier-gates} 가 켜졌을 때만 한다 (기본 꺼짐).
 */
@Service
public class ContentTierGate {
    private final JdbcClient db;
    private final StoryFeatureProperties features;
    private final AdminGuard admins;
    private final Instant legacyBefore;

    public ContentTierGate(JdbcClient db, StoryFeatureProperties features, AdminGuard admins,
            @Value("${app.story.content-tier-legacy-before:2026-10-27T00:00:00Z}") Instant legacyBefore) {
        this.db = db;
        this.features = features;
        this.admins = admins;
        this.legacyBefore = legacyBefore;
    }

    public boolean enforced() {
        return features.mainStory() && features.contentTierGates();
    }

    /** 등급 진행과 상관없이 모든 등급을 쓸 수 있는 계정인가 (관리자 · 메인 스토리 전 계정). */
    public boolean everythingUnlocked(UUID playerId) {
        if (admins.isActiveAdminPlayer(playerId)) return true;
        return db.sql("SELECT created_at < ? FROM players WHERE id=?")
                .params(Timestamp.from(legacyBefore), playerId).query(Boolean.class).optional().orElse(false);
    }

    /** 게이트가 켜져 있고 잠긴 등급이면 정확한 해금 조건으로 거절한다. */
    public void requirePlayable(UUID playerId, String code) {
        if (!enforced()) return;
        ContentTier tier = ContentTiers.tierOf(code).orElse(null);
        if (tier == null) return;
        Progress p = db.sql("SELECT current_chapter,current_step,status FROM main_story_progress WHERE player_id=?")
                .param(playerId).query((rs, n) -> new Progress(rs.getInt(1), rs.getString(2), rs.getString(3)))
                .optional().orElse(null);
        if (p == null) return; // 스토리에 참가하지 않은 계정은 예전처럼
        if (ContentTiers.playable(code, p.chapter(), p.step(), p.status(), false)) return;
        if (everythingUnlocked(playerId)) return;
        throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, tier.lockMessage());
    }

    private record Progress(int chapter, String step, String status) {}
}
