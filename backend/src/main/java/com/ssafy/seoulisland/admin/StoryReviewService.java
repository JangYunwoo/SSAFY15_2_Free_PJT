package com.ssafy.seoulisland.admin;

import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.story.MainStoryCampaign;
import java.sql.Timestamp;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 2번작업 추가 1장 — 스토리 검토 모드.
 *
 * <p>관리자가 관리자 · QA(베타 테스터) 계정에 켜 두면, 그 계정은 게임 안에서 메인 스토리를 한 칸씩 앞 · 뒤로 넘길 수 있다.
 * 순서는 1~6장의 단계({@link AdminStoryOpsService#CHAPTER_STEPS}) → 캠페인 막(ACT3 → ACT4 → ACT5 → FINALE). 막 안의 여권 칸 ·
 * 사업 정산은 원장 데이터라 한 칸씩 만들지 않고 막 단위로만 넘긴다 (관리자 단계 이동과 같은 단위).
 *
 * <ul>
 *   <li>이동은 {@link AdminStoryOpsService#relocate} 를 그대로 쓴다: 고른 단계와 그 뒤 완료 기록만 지우고 보상 기록 · 원장은 그대로.</li>
 *   <li>{@code next} 로 건너뛴 단계에는 {@code evidence_json.reviewSkip=true} 완료 기록을 남긴다. 다음 단계가 "앞 단계 완료 시각 뒤" 원장만
 *       인정하므로, 이 기록이 없으면 옛 원장으로 곧바로 다시 넘어가 버린다. 보상 · 보물 · 코인은 만들지 않는다.</li>
 *   <li>6장 마지막 → 3막: 진행을 COMPLETED 로 두고 캠페인 행을 ACT3 로 만든다 (6장 보물 · 3막 보상은 주지 않음).
 *       3막 → 6장 마지막: 캠페인 행을 지우고 6장 마지막 단계로 되돌린다.</li>
 *   <li>모든 이동은 감사 로그 {@code MAIN_STORY_REVIEW_STEP} (이전 · 이후 자리, {@code rewardsGranted: 0}).</li>
 * </ul>
 */
@Service
public class StoryReviewService {
    public record Toggle(Boolean enabled, String reason) {}
    public record StepRequest(String direction, String from) {}

    /** 넘기는 순서의 한 칸: 장+단계 또는 캠페인 막. */
    record Pos(Integer chapter, String step, String act) {
        String key() { return act != null ? act : chapter + ":" + step; }
    }

    static final List<Pos> SEQUENCE;
    static {
        List<Pos> seq = new ArrayList<>();
        for (int chapter = 1; chapter <= 6; chapter++)
            for (String step : AdminStoryOpsService.CHAPTER_STEPS.get(chapter)) seq.add(new Pos(chapter, step, null));
        for (String act : AdminStoryOpsService.CAMPAIGN_ACTS) seq.add(new Pos(null, null, act));
        SEQUENCE = List.copyOf(seq);
    }

    private final JdbcClient db;
    private final AdminAuditLog audit;
    private final AdminStoryOpsService storyOps;

    public StoryReviewService(JdbcClient db, AdminAuditLog audit, AdminStoryOpsService storyOps) {
        this.db = db;
        this.audit = audit;
        this.storyOps = storyOps;
    }

    /** 관리자 상세 창에 보일 검토 모드 상태 (켠 적 없으면 enabled=false). */
    public Map<String, Object> state(UUID playerId) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("enabled", false);
        m.put("allowed", allowedAccount(playerId));
        db.sql("SELECT enabled,enabled_by,enabled_at,reason,updated_at FROM main_story_review_modes WHERE player_id=?")
                .param(playerId).query((rs, n) -> {
                    m.put("enabled", rs.getBoolean(1));
                    m.put("enabledBy", rs.getObject(2, UUID.class));
                    m.put("enabledAt", iso(rs.getTimestamp(3)));
                    m.put("reason", rs.getString(4));
                    m.put("updatedAt", iso(rs.getTimestamp(5)));
                    return m;
                }).optional();
        return m;
    }

    /** 관리자: 검토 모드 켜기 · 끄기 (사유 1~500자 · 감사 로그). 켜기는 관리자 · 베타 테스터 계정만. */
    @Transactional
    public Map<String, Object> set(UUID adminPlayerId, UUID playerId, Toggle in, String ip) {
        if (in == null || in.enabled() == null)
            throw new ApiProblem(400, "INVALID_REQUEST", "enabled 를 true · false 로 넣어 주세요.");
        String reason = in.reason() == null ? "" : in.reason().strip();
        if (reason.isEmpty() || reason.length() > 500)
            throw new ApiProblem(400, "INVALID_REASON", "작업 사유를 1~500자로 입력해 주세요.");
        db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(playerId).query(UUID.class).optional()
                .orElseThrow(() -> new ApiProblem(404, "NOT_FOUND", "플레이어를 찾을 수 없어요."));
        if (in.enabled() && !allowedAccount(playerId))
            throw new ApiProblem(409, "REVIEW_MODE_NOT_ALLOWED", "스토리 검토 모드는 관리자 · 베타 테스터(QA) 계정에만 켤 수 있어요.");
        boolean before = enabled(playerId);
        if (before != in.enabled()) {
            db.sql(in.enabled() ? """
                    INSERT INTO main_story_review_modes(player_id,enabled,enabled_by,enabled_at,reason,updated_by)
                    VALUES (:p,true,:a,now(),:r,:a)
                    ON CONFLICT (player_id) DO UPDATE SET enabled=true,enabled_by=:a,enabled_at=now(),reason=:r,
                        updated_by=:a,updated_at=now()
                    """ : """
                    UPDATE main_story_review_modes SET enabled=false,reason=:r,updated_by=:a,updated_at=now()
                     WHERE player_id=:p
                    """).param("p", playerId).param("a", adminPlayerId).param("r", reason).update();
            audit.record(new AdminAuditLog.Entry(adminPlayerId, "MAIN_STORY_REVIEW_MODE", "PLAYER", playerId.toString(),
                    reason, Map.of("before", before, "after", in.enabled()), null, ip));
        }
        Map<String, Object> out = state(playerId);
        out.put("playerId", playerId);
        out.put("changed", before != in.enabled());
        return out;
    }

    /** 내 계정: 검토 모드 상태와 지금 자리 (꺼져 있으면 enabled=false 만). */
    @Transactional(readOnly = true)
    public Map<String, Object> mine(UUID playerId) {
        if (!usable(playerId)) return Map.of("enabled", false);
        return view(playerId, false);
    }

    /** 내 계정: 한 칸 앞 · 뒤로. 꺼진 계정 403, 본편을 끝낸 계정 409, 양 끝 409. 보상은 없다. */
    @Transactional
    public Map<String, Object> step(UUID playerId, StepRequest in, String ip) {
        if (!usable(playerId))
            throw new ApiProblem(403, "REVIEW_MODE_OFF", "스토리 검토 모드가 켜진 계정만 단계를 넘길 수 있어요.");
        String direction = in == null || in.direction() == null ? "" : in.direction().strip();
        if (!direction.equals("next") && !direction.equals("prev"))
            throw new ApiProblem(400, "INVALID_DIRECTION", "direction 은 next · prev 중 하나예요.");
        var before = storyOps.progress(playerId, true);
        if (before == null) throw new ApiProblem(404, "MAIN_STORY_NOT_FOUND", "메인 스토리 진행 기록이 없습니다.");
        if (storyOps.finished(playerId))
            throw new ApiProblem(409, "MAIN_STORY_FINALE_DONE", "본편을 끝낸 계정이라 단계를 옮길 수 없어요.");
        Cursor at = cursor(before, storyOps.campaignAct(playerId));
        // 화면이 본 자리와 지금 자리가 다르면 (두 번 누름 · 다른 창) 아무것도 하지 않고 지금 자리를 돌려준다.
        if (in.from() != null && !in.from().isBlank() && !in.from().strip().equals(at.key()))
            return view(playerId, false);
        int targetIndex = direction.equals("next") ? at.nextIndex() : at.prevIndex();
        if (targetIndex < 0 || targetIndex >= SEQUENCE.size())
            throw new ApiProblem(409, "REVIEW_STEP_EDGE", direction.equals("next") ? "마지막 단계예요." : "첫 단계예요.");
        Pos target = SEQUENCE.get(targetIndex);

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("operation", "MAIN_STORY_REVIEW_STEP");
        payload.put("direction", direction);
        payload.put("before", at.key());
        payload.put("after", target.key());
        int markers = 0;
        if (direction.equals("next") && at.exact() && at.pos().act() == null) markers = markSkipped(playerId, at.pos());
        payload.put("reviewSkipMarkers", markers);

        if (target.act() != null && !"COMPLETED".equals(before.status())) {
            // 6장 마지막 → 3막: 본편 1부 완료 상태만 만든다 (보물 · 보상 없음)
            db.sql("""
                    UPDATE main_story_progress SET status='COMPLETED',current_chapter=6,current_step='COMPLETED',
                           max_reached_chapter=GREATEST(max_reached_chapter,6),completed_at=now(),updated_at=now()
                     WHERE player_id=?
                    """).param(playerId).update();
            db.sql("""
                    INSERT INTO main_story_campaign(player_id,act) VALUES (?,?)
                    ON CONFLICT (player_id) DO UPDATE SET act=EXCLUDED.act,act_started_at=now(),updated_at=now()
                    """).params(playerId, target.act()).update();
        } else if (target.act() != null) {
            payload.put("move", storyOps.relocate(playerId, null, null, target.act()).payload());
        } else {
            if ("COMPLETED".equals(before.status()))  // 3막 → 6장 마지막: 캠페인 행을 지워 아직 6장인 계정으로
                payload.put("deletedCampaign", db.sql("DELETE FROM main_story_campaign WHERE player_id=?").param(playerId).update());
            payload.put("move", storyOps.relocate(playerId, target.chapter(), target.step(), null).payload());
        }
        payload.put("rewardsGranted", 0);
        audit.record(new AdminAuditLog.Entry(playerId, "MAIN_STORY_REVIEW_STEP", "PLAYER", playerId.toString(),
                "스토리 검토 모드 " + (direction.equals("next") ? "다음" : "이전"), payload, null, ip));
        return view(playerId, true);
    }

    /** 건너뛴 단계의 완료 기록 (보상 없음). 이미 있으면 그대로. */
    private int markSkipped(UUID playerId, Pos pos) {
        return db.sql("""
                INSERT INTO main_story_step_completions(player_id,story_version,chapter,step_code,evidence_json)
                VALUES (?,1,?,?,'{"reviewSkip":true}'::jsonb) ON CONFLICT(player_id,story_version,step_code) DO NOTHING
                """).params(playerId, pos.chapter(), pos.step()).update();
    }

    /**
     * 지금 자리. exact=false 는 순서표에 없는 옛 단계(예: 3장 FARM_HARVEST)에 머문 경우로, 그 장 첫 단계 바로 앞으로 본다.
     */
    record Cursor(Pos pos, int index, boolean exact) {
        String key() { return pos.key(); }
        int nextIndex() { return exact ? index + 1 : index; }
        int prevIndex() { return index - 1; }
    }

    static Cursor cursor(AdminStoryOpsService.Progress p, String campaignAct) {
        if ("COMPLETED".equals(p.status())) {
            String act = campaignAct == null || !AdminStoryOpsService.CAMPAIGN_ACTS.contains(campaignAct) ? "ACT3" : campaignAct;
            Pos pos = new Pos(null, null, act);
            return new Cursor(pos, SEQUENCE.indexOf(pos), true);
        }
        Pos pos = new Pos(p.chapter(), p.step(), null);
        int index = SEQUENCE.indexOf(pos);
        if (index >= 0) return new Cursor(pos, index, true);
        int chapterStart = 0;
        for (int i = 0; i < SEQUENCE.size(); i++) {
            Pos s = SEQUENCE.get(i);
            if (s.chapter() != null && s.chapter() >= p.chapter()) { chapterStart = i; break; }
        }
        return new Cursor(pos, chapterStart, false);
    }

    private Map<String, Object> view(UUID playerId, boolean changed) {
        var p = storyOps.progress(playerId, false);
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("enabled", true);
        m.put("changed", changed);
        if (p == null) {
            m.put("available", false);
            return m;
        }
        boolean done = storyOps.finished(playerId);
        Cursor at = cursor(p, storyOps.campaignAct(playerId));
        m.put("available", !done);
        m.put("status", p.status());
        m.put("chapter", at.pos().act() == null ? p.chapter() : null);
        m.put("step", at.pos().act() == null ? p.step() : null);
        m.put("act", at.pos().act());
        m.put("actTitle", at.pos().act() == null ? null : MainStoryCampaign.act(at.pos().act()).title());
        m.put("position", at.key());
        m.put("index", at.index());
        m.put("total", SEQUENCE.size());
        m.put("canPrev", !done && at.prevIndex() >= 0);
        m.put("canNext", !done && at.nextIndex() < SEQUENCE.size());
        return m;
    }

    private boolean enabled(UUID playerId) {
        return db.sql("SELECT COALESCE((SELECT enabled FROM main_story_review_modes WHERE player_id=?),false)")
                .param(playerId).query(Boolean.class).single();
    }

    /** 검토 모드를 쓸 수 있는 계정: 켜져 있고, 지금도 관리자 · 베타 테스터다 (권한을 내리면 바로 막힘). */
    private boolean usable(UUID playerId) {
        return enabled(playerId) && allowedAccount(playerId);
    }

    private boolean allowedAccount(UUID playerId) {
        return db.sql("""
                SELECT EXISTS(SELECT 1 FROM players p JOIN accounts a ON a.id=p.account_id
                               WHERE p.id=? AND a.status='ACTIVE' AND (a.role='ADMIN' OR p.beta_tester))
                """).param(playerId).query(Boolean.class).single();
    }

    private static String iso(Timestamp t) {
        return t == null ? null : t.toInstant().toString();
    }
}
