package com.ssafy.seoulisland.story;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.economy.DailyGameRewardCap;
import com.ssafy.seoulisland.game.ContentTier;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;

/**
 * 콘텐츠 등급 잠금의 서버 판정 ({@link ContentTiers} 규칙 + 플레이어 상태).
 *
 * <p>모두 열림: 관리자 · 메인 스토리 이전에 만든 계정(기존 자유 이용 그대로) · 스토리에 참가하지 않은 계정.
 * 서버 거절({@link #requirePlayable})은 {@code app.story.features.content-tier-gates} 가 켜졌을 때만 한다 (기본 꺼짐).
 * 맛보기(메인 스토리 v2 S7): 잠긴 콘텐츠 중 {@link ContentTiers#TASTE_CONTENT} 는 하루(한국시간 오전 5시 경계) 한 판,
 * 보상 · 랭킹 · 시즌 없이 들어갈 수 있다 ({@code content_taste_uses}).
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

    /** 섬에는 잠긴 콘텐츠가 없다 (2026-11-05): 등급 잠금 설정(content-tier-gates)을 켜도 거절 · 맛보기 없이 모두 열림. */
    public boolean enforced() {
        return false;
    }

    /** 등급 진행과 상관없이 모든 등급을 쓸 수 있는 계정인가 (관리자 · 메인 스토리 전 계정). */
    public boolean everythingUnlocked(UUID playerId) {
        if (admins.isActiveAdminPlayer(playerId)) return true;
        return db.sql("SELECT created_at < ? FROM players WHERE id=?")
                .params(Timestamp.from(legacyBefore), playerId).query(Boolean.class).optional().orElse(false);
    }

    /** 게이트가 켜져 있고 잠긴 등급이면 정확한 해금 조건으로 거절한다. */
    public void requirePlayable(UUID playerId, String code) {
        requirePlayable(playerId, code, false, Instant.now());
    }

    /** 들어가는 방식. TASTE = 잠긴 콘텐츠의 오늘 맛보기 판 (호출자가 같은 트랜잭션에서 {@link #claimTaste} 로 기록한다). */
    public enum Access { OPEN, TASTE }

    /**
     * 게이트가 꺼져 있거나 열린 콘텐츠면 OPEN. 잠겼으면: 맛보기를 원하고 지원하는 콘텐츠이고 오늘 아직 안 썼으면 TASTE,
     * 오늘 이미 썼으면 "오늘 맛보기는 끝!", 그 밖에는 정확한 해금 조건으로 거절한다.
     */
    public Access requirePlayable(UUID playerId, String code, boolean wantsTaste, Instant now) {
        ContentTier tier = lockedTier(playerId, code);
        if (tier == null) return Access.OPEN;
        if (wantsTaste && ContentTiers.tasteable(code)) {
            if (tastedToday(playerId, now).contains(code)) throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, TASTE_USED_MESSAGE);
            return Access.TASTE;
        }
        throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, tier.lockMessage());
    }

    /** 게이트가 꺼져 있거나 열린(또는 임무가 요구하는) 콘텐츠인가. 맛보기는 따지지 않는다. */
    public boolean freelyPlayable(UUID playerId, String code) {
        return lockedTier(playerId, code) == null;
    }

    public static final String TASTE_USED_MESSAGE = "오늘 맛보기는 끝! 내일(오전 5시 뒤) 다시 할 수 있어요.";

    /** 오늘 맛보기를 기록한다. 같은 날 이미 썼으면 false (PK 가 동시 요청도 하나만 통과시킴). runId: 섬 미니게임 티켓 */
    public boolean claimTaste(UUID playerId, String code, UUID runId, Instant now) {
        return db.sql("""
                INSERT INTO content_taste_uses(player_id,content_key,taste_day,run_id,used_at) VALUES (?,?,?,?,?)
                ON CONFLICT (player_id,content_key,taste_day) DO NOTHING
                """).params(playerId, code, DailyGameRewardCap.dayOf(now), runId, Timestamp.from(now)).update() == 1;
    }

    /** 이 미니게임 티켓이 맛보기 판인가 */
    public boolean tasteRun(UUID runId) {
        return db.sql("SELECT EXISTS(SELECT 1 FROM content_taste_uses WHERE run_id=?)").param(runId).query(Boolean.class).single();
    }

    /** 오늘(한국시간 오전 5시 기준) 맛보기를 쓴 콘텐츠 코드 */
    public List<String> tastedToday(UUID playerId, Instant now) {
        return db.sql("SELECT content_key FROM content_taste_uses WHERE player_id=? AND taste_day=? ORDER BY content_key")
                .params(playerId, DailyGameRewardCap.dayOf(now)).query(String.class).list();
    }

    /** 게이트가 켜져 있고 이 플레이어에게 잠긴 콘텐츠면 그 등급, 아니면 null */
    private ContentTier lockedTier(UUID playerId, String code) {
        if (!enforced()) return null;
        ContentTier tier = ContentTiers.tierOf(code).orElse(null);
        if (tier == null) return null;
        Progress p = db.sql("SELECT current_chapter,current_step,status FROM main_story_progress WHERE player_id=?")
                .param(playerId).query((rs, n) -> new Progress(rs.getInt(1), rs.getString(2), rs.getString(3)))
                .optional().orElse(null);
        if (p == null) return null; // 스토리에 참가하지 않은 계정은 예전처럼
        if (ContentTiers.playable(code, p.chapter(), p.step(), p.status(), false)) return null;
        if (everythingUnlocked(playerId)) return null;
        return tier;
    }

    private record Progress(int chapter, String step, String status) {}
}
