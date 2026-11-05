package com.ssafy.seoulisland.story;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.business.BusinessSector;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;

import tools.jackson.databind.json.JsonMapper;

/**
 * 5막 '서울의 부자가 되다' 최종 자격과 피날레 (2번작업 8단계).
 *
 * <ul>
 *   <li>자격: 서버 한 번의 판정으로 7개 조건을 모두 본다 — 프리미엄 아파트 · 레이싱 최고 숙련 · 모든 게임 최고 숙련
 *       · 사업(정산 3회 · 흑자 2회) · 콘텐츠 스탬프 · 배틀로얄 · 활동일. 목표 값은 {@link FinaleProperties} 한 곳.
 *       순자산 · 사업 누적 순이익은 금액 조건이 아니라 엔딩 기록(스냅샷)으로만 남는다.</li>
 *   <li>5막에서 모두 채우면 캠페인이 FINALE 로 바로 바뀐다 (최종 자격 즉시 갱신). 완료 확정은 FINALE → FREE_PLAY 한 번뿐이고,
 *       보상(main_story_reward_claims 'FINALE_ENDING') · 개인 기록 스냅샷 · 완료 행을 같은 거래에서 만든다.</li>
 *   <li>엔딩은 완료 뒤에 재생한다. 재생 · 건너뛰기 · 로딩 실패는 확인 상태만 남기고 완료 · 보상에 영향이 없다. 언제든 다시 볼 수 있다.</li>
 * </ul>
 * 잠금: players 행. 같은 Idempotency-Key 재전송은 저장된 응답 ({@link BusinessOperations}).
 */
@Service
public class FinaleService {
    static final String REWARD_CODE = "FINALE_ENDING";
    private static final List<String> ENDING_STATUSES = List.of("WATCHED", "SKIPPED", "FALLBACK");

    /** 조건 하나: 지금 값 · 목표 · 못 채웠을 때 할 일 (채웠으면 blocker=null). */
    public record Condition(String code, String title, boolean met, long current, long target, String unit, String blocker) {}

    /** masteries = 모든 게임 최고 숙련 조건의 게임별 레벨 (5막 패널 목록). */
    public record Qualification(String act, boolean eligibleAct, boolean qualified, List<Condition> conditions,
            List<LongGoalService.GameLevel> masteries) {}

    public record Ending(Instant completedAt, long rewardCoins, Map<String, Object> snapshot, String endingStatus, int viewCount) {}

    public record View(boolean enabled, Qualification qualification, boolean completed, Ending ending) {}

    private final JdbcClient db;
    private final LongGoalService longGoals;
    private final ContentPassportService passport;
    private final BusinessOperations operations;
    private final FinaleProperties props;
    private final JsonMapper json;
    private final StoryActGates gates;

    public FinaleService(JdbcClient db, LongGoalService longGoals, ContentPassportService passport, BusinessOperations operations,
            FinaleProperties props, JsonMapper json, StoryActGates gates) {
        this.gates = gates;
        this.db = db;
        this.longGoals = longGoals;
        this.passport = passport;
        this.operations = operations;
        this.props = props;
        this.json = json;
    }

    @Transactional
    public View view(UUID playerId) {
        Qualification q = evaluate(playerId);
        Ending ending = ending(playerId);
        return new View(gates.finaleCompletionEnabled(), q, ending != null, ending);
    }

    /** 7개 조건을 한 번에 판정한다. 5막에서 모두 채우면 FINALE 로 넘긴다 (되돌리지 않음). */
    @Transactional
    public Qualification evaluate(UUID playerId) {
        syncActivityDays(playerId);
        var goals = longGoals.of(playerId);
        List<Condition> c = new ArrayList<>();
        var apt = goals.premiumApartment();
        c.add(new Condition("PREMIUM_APARTMENT", "프리미엄 아파트", apt.met(), apt.met() ? 1 : 0, 1, "채",
                !apt.owned() ? "펜트하우스(APARTMENT · PENTHOUSE) 매물을 사 주세요."
                        : !apt.noOverdueLoan() ? "만기가 지난 대출을 먼저 갚아 주세요."
                        : !apt.upkeepSettled() ? "아파트를 가진 채로 이번 주 유지비를 한 번 내 주세요."
                        : !apt.met() ? "펜트하우스에 걸린 대출을 다 갚아 주세요." : null));
        var racing = goals.racingMastery();
        c.add(new Condition("RACING_MASTERY", "레이싱 숙련", racing.met(), racing.level(), racing.maxLevel(), "Lv",
                racing.met() ? null : "레이스를 정상 완주해 레이싱 숙련을 Lv " + racing.maxLevel() + "까지 올려 주세요."));
        var games = goals.gameMasteries();
        String nextGame = games.games().stream().filter(g -> !g.met()).map(LongGoalService.GameLevel::title).findFirst().orElse(null);
        c.add(new Condition("GAME_MASTERY", "모든 게임 숙련", games.met(), games.maxed(), games.total(), "개",
                games.met() ? null : "게임마다 숙련을 Lv " + games.targetLevel() + "까지 올려 주세요. 다음: " + nextGame
                        + " (" + games.maxed() + "/" + games.total() + ")"));
        var biz = goals.business();
        c.add(new Condition("BUSINESS", "사업 정산 3회 · 흑자 2회", biz.storyGoalMet(), biz.settlements(), 3, "회",
                biz.storyGoalMet() ? null : "한 업종에서 주간 정산 3회(흑자 2회 이상)를 마쳐 주세요. 지금 " + biz.settlements()
                        + "회 · 흑자 " + biz.profitable() + "회."));
        var pp = passport.get(playerId);
        c.add(new Condition("PASSPORT", "콘텐츠 스탬프", pp.complete(), pp.requiredDone(), pp.requiredTotal(), "칸",
                pp.complete() ? null : "콘텐츠 스탬프의 빈 칸을 채워 주세요."));
        var br = goals.battleRoyale();
        c.add(new Condition("BATTLE_ROYALE", "배틀로얄 정상 경기 · 상위권", br.met(), br.matches(), br.requiredMatches(), "판",
                br.met() ? null : br.matches() < br.requiredMatches() ? "배틀로얄을 잠수 없이 " + br.requiredMatches() + "판 끝까지 해 주세요."
                        : "배틀로얄에서 참가자 상위 절반 안에 한 번 들어 주세요."));
        int days = activeDays(playerId);
        c.add(new Condition("ACTIVE_DAYS", "활동일", days >= props.activeDays(), days, props.activeDays(), "일",
                days >= props.activeDays() ? null : "서로 다른 날에 돈을 벌거나 경기를 해 주세요. 하루 한 번이면 충분해요."));
        String act = act(playerId);
        boolean eligibleAct = "ACT5".equals(act) || "FINALE".equals(act) || "FREE_PLAY".equals(act);
        boolean qualified = eligibleAct && c.stream().allMatch(Condition::met);
        if (qualified && "ACT5".equals(act) && gates.allowsEntry("FINALE")) {
            db.sql("UPDATE main_story_campaign SET act='FINALE',act_started_at=now(),updated_at=now() WHERE player_id=? AND act='ACT5'")
                    .param(playerId).update();
            act = "FINALE";
        }
        return new Qualification(act, eligibleAct, qualified, c, games.games());
    }

    /** 본편 완료 확정: 자격을 서버가 다시 판정하고 보상 · 스냅샷을 한 번만 만든다. 이미 끝냈으면 그대로 돌려준다. */
    @Transactional
    public BusinessOperations.Result complete(UUID playerId, String key) {
        lock(playerId);
        return operations.execute(playerId, "MAIN_STORY_FINALE", key, "story:finale:v1", 200, operation -> {
            Ending done = ending(playerId);
            if (done != null) return body(playerId, done, false);
            if (!gates.finaleCompletionEnabled())
                throw new ApiProblem(409, "FINALE_DISABLED", "지금은 본편 완료를 잠시 멈췄어요. 진행 기록은 그대로 남아 있어요.");
            Qualification q = evaluate(playerId);
            if (!q.qualified())
                throw new ApiProblem(409, "FINALE_NOT_QUALIFIED", "아직 최종 조건을 다 채우지 않았어요.",
                        Map.of("blockers", q.conditions().stream().filter(x -> !x.met()).map(Condition::code).toList()));
            boolean claimed = db.sql("SELECT EXISTS(SELECT 1 FROM main_story_reward_claims WHERE player_id=? AND reward_code=?)")
                    .params(playerId, REWARD_CODE).query(Boolean.class).single();
            long reward = claimed ? 0 : com.ssafy.seoulisland.economy.DevelopmentIncomeBonus.apply(db, playerId,
                    com.ssafy.seoulisland.economy.CoinReasonType.MAIN_STORY_REWARD, props.rewardCoins());
            if (reward > 0) {
                long after = db.sql("UPDATE players SET coin_balance=coin_balance+?,row_version=row_version+1,updated_at=now() WHERE id=? RETURNING coin_balance")
                        .params(reward, playerId).query(Long.class).single();
                db.sql("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id) VALUES(?,?,?,?,'MAIN_STORY_REWARD',?,?)")
                        .params(UUID.randomUUID(), playerId, reward, after, operation, operation).update();
            }
            if (!claimed)
                db.sql("INSERT INTO main_story_reward_claims(player_id,reward_code,reward_type,business_operation_id) VALUES(?,?,'COIN',?)")
                        .params(playerId, REWARD_CODE, operation).update();
            Map<String, Object> snapshot = snapshot(playerId);
            db.sql("""
                    INSERT INTO main_story_finale(player_id,reward_coins,snapshot,business_operation_id)
                    VALUES(?,?,CAST(? AS jsonb),?)
                    """).params(playerId, reward, write(snapshot), operation).update();
            db.sql("UPDATE main_story_campaign SET act='FREE_PLAY',act_started_at=now(),updated_at=now() WHERE player_id=? AND act IN ('ACT5','FINALE')")
                    .param(playerId).update();
            return body(playerId, ending(playerId), true);
        });
    }

    /** 엔딩 확인 상태: WATCHED · SKIPPED · FALLBACK. 다 본 기록(WATCHED)은 건너뛰기로 덮지 않는다. 완료 · 보상과 무관. */
    @Transactional
    public Ending recordView(UUID playerId, String status) {
        if (status == null || !ENDING_STATUSES.contains(status))
            throw new ApiProblem(400, "INVALID_ENDING_STATUS", "엔딩 상태는 WATCHED · SKIPPED · FALLBACK 중 하나예요.");
        int n = db.sql("""
                UPDATE main_story_finale
                   SET ending_status = CASE WHEN ending_status='WATCHED' THEN 'WATCHED' ELSE ? END,
                       ending_viewed_at = COALESCE(ending_viewed_at, now()), view_count = view_count + 1
                 WHERE player_id=?
                """).params(status, playerId).update();
        if (n == 0) throw new ApiProblem(409, "FINALE_NOT_COMPLETED", "본편을 완료한 뒤에 엔딩을 볼 수 있어요.");
        return ending(playerId);
    }

    Ending ending(UUID playerId) {
        return db.sql("SELECT completed_at,reward_coins,snapshot::text,ending_status,view_count FROM main_story_finale WHERE player_id=?")
                .param(playerId).query((rs, n) -> new Ending(rs.getTimestamp(1).toInstant(), rs.getLong(2), read(rs.getString(3)),
                        rs.getString(4), rs.getInt(5))).optional().orElse(null);
    }

    /**
     * 피날레 애니메이션용 지금 기록 (1101 #22). 6장을 끝낸 순간 · 다시 보기마다 서버 원장에서 새로 센다 — 얼린 엔딩 스냅샷과 같은 모양.
     * 읽기 전용 화면용이라 완료 · 보상과 무관하다.
     */
    @Transactional
    public Map<String, Object> recap(UUID playerId) {
        syncActivityDays(playerId);
        return snapshot(playerId);
    }

    /** 활동일 원장을 기존 서버 원장으로 채운다 (빠진 날만 · 멱등). */
    void syncActivityDays(UUID playerId) {
        db.sql("""
                INSERT INTO player_activity_days(player_id, activity_day, first_source)
                SELECT :p, d, min(src) FROM (
                    SELECT (created_at AT TIME ZONE 'Asia/Seoul')::date AS d, 'INCOME' AS src FROM income_events WHERE player_id=:p
                    UNION ALL
                    SELECT (created_at AT TIME ZONE 'Asia/Seoul')::date, 'RACING' FROM racing_results WHERE player_id=:p AND NOT dnf
                    UNION ALL
                    SELECT (m.finished_at AT TIME ZONE 'Asia/Seoul')::date, 'BATTLE'
                      FROM battle_results r JOIN battle_matches m ON m.id = r.match_id
                     WHERE r.player_id=:p AND m.status='finished' AND m.finished_at IS NOT NULL AND NOT r.left_match
                    UNION ALL
                    SELECT (submitted_at AT TIME ZONE 'Asia/Seoul')::date, 'MINIGAME' FROM minigame_runs
                     WHERE player_id=:p AND status='ACCEPTED' AND submitted_at IS NOT NULL
                    UNION ALL
                    SELECT (created_at AT TIME ZONE 'Asia/Seoul')::date, 'COIN' FROM coin_transactions
                     WHERE player_id=:p AND reason_type IN ('QUEST_REWARD','GAME_REWARD','FISH_SALE','FARM_CROP_SELL','MARKET_SELL',
                                                            'PROPERTY_INCOME','BUSINESS_SETTLEMENT')
                ) x GROUP BY d
                ON CONFLICT DO NOTHING
                """).param("p", playerId).update();
    }

    int activeDays(UUID playerId) {
        return db.sql("SELECT count(*)::int FROM player_activity_days WHERE player_id=?").param(playerId).query(Integer.class).single();
    }

    /**
     * 엔딩 자막에 쓸 개인 기록 (완료 순간에 얼린다). 기록이 없는 값은 넣지 않는다 — 화면은 빈 장면을 생략한다.
     */
    Map<String, Object> snapshot(UUID playerId) {
        Map<String, Object> s = new LinkedHashMap<>();
        put(s, "nickname", db.sql("SELECT nickname FROM players WHERE id=?").param(playerId).query(String.class).optional().orElse(null));
        put(s, "arrivedAt", db.sql("SELECT started_at FROM main_story_progress WHERE player_id=?").param(playerId)
                .query(Timestamp.class).optional().map(t -> t.toInstant().toString()).orElse(null));
        put(s, "activeDays", activeDays(playerId));
        // 메인 스토리 6장 중 끝낸 장 (COMPLETED = 6장 모두)
        put(s, "chaptersCleared", db.sql("""
                SELECT CASE WHEN status='COMPLETED' THEN 6 ELSE GREATEST(current_chapter - 1, 0) END FROM main_story_progress WHERE player_id=?
                """).param(playerId).query(Integer.class).optional().orElse(null));
        put(s, "placesVisited", db.sql("SELECT count(*) FROM player_place_discoveries WHERE player_id=?").param(playerId).query(Long.class).single());
        db.sql("SELECT COALESCE(SUM(catch_count),0), count(*) FROM fish_collection WHERE player_id=?").param(playerId)
                .query((java.sql.ResultSet rs) -> {
                    put(s, "fishCaught", rs.getLong(1));
                    put(s, "fishSpecies", rs.getLong(2));
                });
        put(s, "drawnRides", db.sql("SELECT count(*) FROM drawn_vehicles WHERE owner_player_id=? AND deleted_at IS NULL")
                .param(playerId).query(Long.class).single());
        Map<String, Long> income = new LinkedHashMap<>();
        db.sql("SELECT content_key, count(*), COALESCE(SUM(paid_amount),0) FROM income_events WHERE player_id=? GROUP BY content_key")
                .param(playerId).query((java.sql.ResultSet rs) -> {
                    income.put(rs.getString(1) + ":count", rs.getLong(2));
                    income.put(rs.getString(1) + ":paid", rs.getLong(3));
                });
        put(s, "totalEarned", income.entrySet().stream().filter(e -> e.getKey().endsWith(":paid") && !e.getKey().startsWith("CASINO"))
                .mapToLong(Map.Entry::getValue).sum());
        put(s, "deliveries", income.get("DELIVERY:count"));
        put(s, "fishSold", income.get("FISHING:count"));
        put(s, "cropsSold", income.get("FARMING:count"));
        put(s, "duckboatMatches", income.get("DUCKBOAT:count"));
        put(s, "coopMatches", income.get("COOP_BUILD:count"));
        put(s, "firstCar", db.sql("""
                SELECT m.display_name FROM player_vehicle_models v JOIN vehicle_models m ON m.model_code=v.model_code
                 WHERE v.player_id=? ORDER BY v.purchased_at LIMIT 1
                """).param(playerId).query(String.class).optional().orElse(null));
        put(s, "vehicles", db.sql("SELECT count(*) FROM player_vehicle_models WHERE player_id=?").param(playerId).query(Long.class).single());
        put(s, "homes", db.sql("""
                SELECT count(*) FROM owned_assets oa JOIN property_instances pi ON pi.owned_asset_id=oa.id AND pi.released_at IS NULL
                 WHERE oa.owner_player_id=? AND oa.asset_type='PROPERTY' AND oa.lifecycle_status='ACTIVE'
                """).param(playerId).query(Long.class).single());
        var goals = longGoals.of(playerId);
        if (goals.premiumApartment().owned()) s.put("premiumApartment", true);
        put(s, "racingLevel", goals.racingMastery().level());
        put(s, "gamesMastered", goals.gameMasteries().maxed());
        db.sql("SELECT count(*), min(finish_rank), min(best_lap_time) FROM racing_results WHERE player_id=? AND NOT dnf")
                .param(playerId).query((java.sql.ResultSet rs) -> {
                    put(s, "racesFinished", rs.getLong(1));
                    put(s, "bestRaceRank", rs.getObject(2) == null ? null : rs.getInt(2));
                    put(s, "bestLapSeconds", rs.getBigDecimal(3) == null ? null : rs.getBigDecimal(3).doubleValue());
                });
        if (db.sql("SELECT EXISTS(SELECT 1 FROM player_passport_entries WHERE player_id=? AND item_code='DRIVE_F1')")
                .param(playerId).query(Boolean.class).single()) s.put("f1Driven", true);
        if (db.sql("SELECT EXISTS(SELECT 1 FROM player_passport_entries WHERE player_id=? AND item_code='CASINO_TRY')")
                .param(playerId).query(Boolean.class).single()) s.put("casinoTried", true);
        put(s, "battleMatches", goals.battleRoyale().matches());
        put(s, "bestBattlePlacement", goals.battleRoyale().bestPlacement());
        var biz = goals.business();
        if (biz.sector() != null) {
            s.put("businessName", BusinessSector.valueOf(biz.sector()).label);
            put(s, "businessSettlements", biz.settlements());
            s.put("businessNetProfit", biz.cumulativeNetProfit());
        }
        var pp = passport.get(playerId);
        put(s, "passportDone", pp.requiredDone());
        put(s, "passportTotal", pp.requiredTotal());
        s.put("netWorth", goals.netWorth().total());
        return s;
    }

    /** 값이 있을 때만 (0 · null 은 "기록 없음"). */
    private static void put(Map<String, Object> s, String key, Object value) {
        if (value == null) return;
        if (value instanceof Number n && n.doubleValue() == 0) return;
        if (value instanceof String str && str.isBlank()) return;
        s.put(key, value);
    }

    private Map<String, Object> body(UUID playerId, Ending e, boolean newlyCompleted) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("completed", true);
        out.put("newlyCompleted", newlyCompleted);
        out.put("ending", e);
        out.put("coinBalance", db.sql("SELECT coin_balance FROM players WHERE id=?").param(playerId).query(Long.class).single());
        return out;
    }

    private String act(UUID playerId) {
        return db.sql("SELECT act FROM main_story_campaign WHERE player_id=?").param(playerId).query(String.class).optional().orElse(null);
    }

    private void lock(UUID playerId) {
        db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(playerId).query(UUID.class).optional()
                .orElseThrow(() -> new ApiProblem(401, "AUTH_REQUIRED", "플레이어를 찾을 수 없습니다."));
    }

    private String write(Map<String, Object> snapshot) {
        return json.writeValueAsString(snapshot);
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> read(String text) {
        return json.readValue(text, LinkedHashMap.class);
    }
}
