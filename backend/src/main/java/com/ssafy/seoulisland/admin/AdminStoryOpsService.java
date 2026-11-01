package com.ssafy.seoulisland.admin;

import com.ssafy.seoulisland.business.BusinessService;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.story.ContentPassportService;
import com.ssafy.seoulisland.story.FinaleService;
import com.ssafy.seoulisland.story.MainStoryCampaign;
import com.ssafy.seoulisland.story.StoryActGates;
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
 * 2번작업 9단계 — 관리자 메인 스토리 운영.
 *
 * <ul>
 *   <li>{@link #inspect}: 지금 막 · 단계, 막힌 이유(여권 · 사업 · 최종 자격), 증빙 원장 id, 예상 다음 행동, 막별 스위치</li>
 *   <li>{@link #move}: 특정 단계 재시작 · 단계 이동. 보상은 주지도 회수하지도 않는다 (받은 보상 기록은 남겨 다시 받지 않게 한다).
 *       이미 그 자리면 아무것도 바꾸지 않고 감사 로그도 남기지 않는다 (멱등).</li>
 * </ul>
 *
 * <p>조회는 사용자가 화면을 열 때와 같은 정리(여권 소급 인정 · 활동일 동기화 · 자격을 채운 5막 → 피날레)를 함께 한다.
 */
@Service
public class AdminStoryOpsService {
    /** 1~6장의 지금 유효한 단계 순서 (StoryProgressionService 전이와 같다). */
    static final Map<Integer, List<String>> CHAPTER_STEPS = Map.of(
            1, List.of("ARRIVE_GWANGHWAMUN", "REUNION_TALK", "TOUR_GWANGHWAMUN", "OPEN_MAP", "WALK_TO_HONGDAE",
                    "EXPLORE_HONGDAE", "TALK_TO_LOCAL", "DISCOVER_FIRST_PLACE"),
            2, List.of("RIDE_TO_BORI", "TRY_DELIVERY", "MEET_YUNA", "TRY_MINIGAME", "TRY_FISHING", "TRY_FARMING", "FARM_HARVEST",
                    "SELL_AT_BOOTH", "EARN_ACT1_INCOME"),
            3, List.of("WALKING_CHALLENGE", "GET_DRIVING_LICENSE", "COMPLETE_FIRST_RACE", "SAVE_FOR_FIRST_CAR",
                    "RECEIVE_FIRST_VEHICLE"),
            4, List.of("CONSULT_REALTOR", "BUY_FIRST_HOME", "REPAY_STORY_LOAN", "SETTLE_UPKEEP", "BUILD_NPC_AFFECTION",
                    "TRY_TEAM_SPORT"),
            5, List.of("FULFILL_NPC_COMMISSION"),
            6, List.of("COMBINE_CLUES", "CLUE_JAMSIL"));

    /** 6장을 끝낸 뒤 옮길 수 있는 캠페인 막. */
    static final List<String> CAMPAIGN_ACTS = List.of("ACT3", "ACT4", "ACT5", "FINALE");

    public record MoveRequest(Integer chapter, String step, String act, String reason) {}

    private final JdbcClient db;
    private final AdminAuditLog audit;
    private final ContentPassportService passport;
    private final FinaleService finale;
    private final BusinessService business;
    private final StoryActGates gates;

    public AdminStoryOpsService(JdbcClient db, AdminAuditLog audit, ContentPassportService passport, FinaleService finale,
            BusinessService business, StoryActGates gates) {
        this.db = db;
        this.audit = audit;
        this.passport = passport;
        this.finale = finale;
        this.business = business;
        this.gates = gates;
    }

    public Map<String, Object> flags() {
        return gates.describe();
    }

    @Transactional
    public Map<String, Object> inspect(UUID playerId) {
        Progress p = progress(playerId, false);
        if (p == null) throw new ApiProblem(404, "MAIN_STORY_NOT_FOUND", "메인 스토리 진행 기록이 없습니다.");
        var pp = passport.get(playerId);
        String act = pp.act();
        var q = finale.evaluate(playerId);
        act = "COMPLETED".equals(p.status()) ? q.act() : act; // 5막 → 피날레는 evaluate 가 넘긴다
        var biz = business.summary(playerId);

        List<Map<String, Object>> blockers = new ArrayList<>();
        if ("PAUSED".equals(p.status())) blockers.add(blocker("PAUSED", "관리자가 메인 미션을 꺼 두었어요."));
        String nextAct = nextAct(act);
        if (nextAct != null && !gates.allowsEntry(nextAct))
            blockers.add(blocker("ACT_FLAG_OFF", nextAct + " 신규 진입 스위치가 꺼져 있어 지금 막에 머뭅니다."));
        if ("ACT3".equals(act)) {
            pp.items().stream().filter(i -> i.required() && !i.done())
                    .forEach(i -> blockers.add(blocker("PASSPORT:" + i.code(), i.areaTitle() + " · " + i.title())));
        }
        if ("ACT4".equals(act)) {
            if (biz.sector() == null) blockers.add(blocker("BUSINESS_NOT_REGISTERED", "사업을 아직 등록하지 않았어요."));
            else if (!biz.storyGoalMet())
                blockers.add(blocker("BUSINESS_SETTLEMENTS", "정산 " + biz.settlements() + "/3 · 흑자 " + biz.profitable() + "/2"));
        }
        if ("ACT5".equals(act) || "FINALE".equals(act)) {
            q.conditions().stream().filter(c -> !c.met()).forEach(c -> blockers.add(blocker("FINALE:" + c.code(), c.blocker())));
        }

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("playerId", playerId);
        out.put("status", p.status());
        out.put("chapter", p.chapter());
        out.put("step", p.step());
        out.put("act", act);
        out.put("actTitle", "FREE_PLAY".equals(act) ? "자유 플레이" : MainStoryCampaign.act(act).title());
        out.put("epilogueChallenge", pp.epilogueChallenge());
        out.put("passport", Map.of("done", pp.requiredDone(), "total", pp.requiredTotal(), "complete", pp.complete()));
        out.put("business", biz);
        out.put("finale", Map.of("eligibleAct", q.eligibleAct(), "qualified", q.qualified(), "conditions", q.conditions()));
        out.put("blockers", blockers);
        out.put("nextAction", nextAction(p, act, pp.nextGoal(), biz, q));
        out.put("evidence", evidence(playerId));
        out.put("flags", gates.describe());
        out.put("moveTargets", Map.of("chapters", CHAPTER_STEPS, "acts", CAMPAIGN_ACTS));
        return out;
    }

    /**
     * 단계 이동 · 재시작. {@code chapter}+{@code step} 이면 1~6장의 그 단계로, {@code act} 면 6장을 끝낸 계정의 캠페인 막으로.
     * 고른 단계와 그 뒤 단계의 완료 기록만 지운다 (다시 판정되게). 받은 보상 기록 · 원장은 지우지 않으므로 다시 깨도 보상은 없다.
     */
    @Transactional
    public Map<String, Object> move(UUID adminPlayerId, UUID playerId, MoveRequest input, String ip) {
        if (input == null) throw new ApiProblem(400, "INVALID_STORY_MOVE", "옮길 단계를 골라 주세요.");
        String reason = input.reason() == null ? "" : input.reason().strip();
        if (reason.isEmpty() || reason.length() > 500)
            throw new ApiProblem(400, "INVALID_REASON", "작업 사유를 1~500자로 입력해 주세요.");
        Relocation r = relocate(playerId, input.chapter(), input.step(), input.act());
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("operation", "MAIN_STORY_MOVE");
        payload.putAll(r.payload());
        payload.put("rewardsGranted", 0);
        if (r.changed()) {
            audit.record(new AdminAuditLog.Entry(adminPlayerId, "MAIN_STORY_MOVE", "PLAYER", playerId.toString(),
                    reason, payload, null, ip));
        }
        return position(playerId, r.changed());
    }

    /** {@link #relocate} 결과: 바뀌었는가 · 감사 로그에 넣을 이전 상태 · 목표 · 지운 기록 수. */
    record Relocation(boolean changed, Map<String, Object> payload) {}

    /**
     * 단계 이동의 본체 (감사 로그 없이). 관리자 {@link #move} 와 스토리 검토 모드({@link StoryReviewService})가 같이 쓴다.
     * 고른 단계와 그 뒤 단계의 완료 기록만 지운다. 받은 보상 기록 · 원장은 건드리지 않는다.
     */
    @Transactional
    Relocation relocate(UUID playerId, Integer chapterInput, String stepInput, String actInput) {
        boolean toAct = actInput != null && !actInput.isBlank();
        if (toAct == (chapterInput != null))
            throw new ApiProblem(400, "INVALID_STORY_MOVE", "장+단계 또는 막 중 하나만 골라 주세요.");
        Progress before = progress(playerId, true);
        if (before == null) throw new ApiProblem(404, "MAIN_STORY_NOT_FOUND", "메인 스토리 진행 기록이 없습니다.");
        if (finished(playerId))
            throw new ApiProblem(409, "MAIN_STORY_FINALE_DONE", "본편을 끝낸 계정이라 단계를 옮길 수 없어요. 완료 기록은 그대로 둡니다.");
        String campaignBefore = campaignAct(playerId);

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("playerId", playerId.toString());
        payload.put("previous", Map.of("status", before.status(), "chapter", before.chapter(), "step", before.step(),
                "campaignAct", campaignBefore == null ? "" : campaignBefore));
        boolean changed;
        if (toAct) {
            String act = actInput.strip();
            if (!CAMPAIGN_ACTS.contains(act))
                throw new ApiProblem(400, "INVALID_STORY_ACT", "막은 ACT3 · ACT4 · ACT5 · FINALE 중에서 골라 주세요.");
            if (!"COMPLETED".equals(before.status()))
                throw new ApiProblem(409, "MAIN_STORY_NOT_CLEARED", "6장까지 끝낸 계정만 막을 옮길 수 있어요. 장+단계로 옮겨 주세요.");
            changed = !act.equals(campaignBefore);
            if (changed) {
                db.sql("""
                        INSERT INTO main_story_campaign(player_id,act) VALUES (?,?)
                        ON CONFLICT (player_id) DO UPDATE SET act=EXCLUDED.act,act_started_at=now(),updated_at=now()
                        """).params(playerId, act).update();
            }
            payload.put("act", act);
        } else {
            int chapter = chapterInput;
            List<String> steps = CHAPTER_STEPS.get(chapter);
            String step = stepInput == null ? null : stepInput.strip();
            if (steps == null || step == null || !steps.contains(step))
                throw new ApiProblem(400, "INVALID_STORY_STEP", "그 장에 없는 단계예요.");
            changed = !("ACTIVE".equals(before.status()) && before.chapter() == chapter && step.equals(before.step()));
            if (changed) {
                List<String> cleared = steps.subList(steps.indexOf(step), steps.size());
                int deleted = db.sql("""
                        DELETE FROM main_story_step_completions
                         WHERE player_id=:p AND (chapter>:c OR (chapter=:c AND step_code IN (:steps)))
                        """).param("p", playerId).param("c", chapter).param("steps", cleared).update();
                db.sql("""
                        DELETE FROM main_story_completion_acknowledgements WHERE player_id=? AND chapter>=?
                        """).params(playerId, chapter).update();
                db.sql("""
                        UPDATE main_story_progress
                           SET status='ACTIVE',current_chapter=?,current_step=?,consecutive_failures=0,assist_level=0,
                               max_reached_chapter=GREATEST(max_reached_chapter,?),completed_at=NULL,updated_at=now()
                         WHERE player_id=?
                        """).params(chapter, step, chapter, playerId).update();
                payload.put("deletedStepCompletions", deleted);
            }
            payload.put("chapter", chapter);
            payload.put("step", step);
        }
        return new Relocation(changed, payload);
    }

    /** 지금 자리 (move 응답 · 검토 모드 응답 공통). */
    Map<String, Object> position(UUID playerId, boolean changed) {
        Progress after = progress(playerId, false);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("playerId", playerId);
        result.put("changed", changed);
        result.put("status", after.status());
        result.put("chapter", after.chapter());
        result.put("step", after.step());
        result.put("campaignAct", campaignAct(playerId));
        return result;
    }

    boolean finished(UUID playerId) {
        return db.sql("SELECT EXISTS(SELECT 1 FROM main_story_finale WHERE player_id=?)").param(playerId)
                .query(Boolean.class).single();
    }

    private Map<String, Object> evidence(UUID playerId) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("stepCompletions", db.sql("""
                SELECT chapter,step_code,completed_at,evidence_json::text FROM main_story_step_completions
                 WHERE player_id=? ORDER BY completed_at
                """).param(playerId).query((rs, n) -> row("chapter", rs.getInt(1), "step", rs.getString(2),
                        "at", iso(rs.getTimestamp(3)), "evidence", rs.getString(4))).list());
        m.put("passportEntries", db.sql("""
                SELECT item_code,evidence_type,evidence_id,completed_at FROM player_passport_entries
                 WHERE player_id=? ORDER BY completed_at
                """).param(playerId).query((rs, n) -> row("item", rs.getString(1), "type", rs.getString(2),
                        "id", rs.getString(3), "at", iso(rs.getTimestamp(4)))).list());
        m.put("rewardClaims", db.sql("""
                SELECT reward_code,reward_type,business_operation_id::text,claimed_at FROM main_story_reward_claims
                 WHERE player_id=? ORDER BY claimed_at
                """).param(playerId).query((rs, n) -> row("code", rs.getString(1), "type", rs.getString(2),
                        "operation", rs.getString(3), "at", iso(rs.getTimestamp(4)))).list());
        return m;
    }

    private static String nextAction(Progress p, String act, ContentPassportService.NextGoal next,
            BusinessService.Summary biz, FinaleService.Qualification q) {
        if ("PAUSED".equals(p.status())) return "관리자가 메인 미션을 다시 켜야 진행할 수 있어요.";
        if (!"COMPLETED".equals(p.status())) return p.chapter() + "장 " + p.step() + " 단계를 서버 기록으로 채우기";
        return switch (act) {
            case "ACT3" -> next == null ? "여권 완성 — 다음 접속 때 4막으로" : "여권 칸 채우기: " + next.title();
            case "ACT4" -> biz.sector() == null ? "업종을 골라 사업 등록하기" : "이번 주 계약을 채우고 주간 정산하기";
            case "ACT5" -> q.conditions().stream().filter(c -> !c.met()).findFirst()
                    .map(c -> c.title() + ": " + c.blocker()).orElse("최종 자격 다시 판정하기");
            case "FINALE" -> "본편 완료 확정하고 엔딩 보기";
            default -> "자유 플레이 (본편 완료)";
        };
    }

    private static String nextAct(String act) {
        return switch (act) {
            case "PROLOGUE" -> "ACT1";
            case "ACT1" -> "ACT2";
            case "ACT2" -> "ACT3";
            case "ACT3" -> "ACT4";
            case "ACT4" -> "ACT5";
            case "ACT5" -> "FINALE";
            default -> null;
        };
    }

    private static Map<String, Object> blocker(String code, String message) {
        return row("code", code, "message", message);
    }

    private static Map<String, Object> row(Object... kv) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) m.put((String) kv[i], kv[i + 1]);
        return m;
    }

    private static String iso(Timestamp t) {
        return t == null ? null : t.toInstant().toString();
    }

    String campaignAct(UUID playerId) {
        return db.sql("SELECT act FROM main_story_campaign WHERE player_id=?").param(playerId).query(String.class)
                .optional().orElse(null);
    }

    Progress progress(UUID playerId, boolean lock) {
        return db.sql("SELECT status,current_chapter,current_step FROM main_story_progress WHERE player_id=?"
                        + (lock ? " FOR UPDATE" : ""))
                .param(playerId).query((rs, n) -> new Progress(rs.getString(1), rs.getInt(2), rs.getString(3)))
                .optional().orElse(null);
    }

    record Progress(String status, int chapter, String step) {}
}
