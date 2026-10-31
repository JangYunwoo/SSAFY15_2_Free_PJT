package com.ssafy.seoulisland.story;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.game.ContentTier;
import com.ssafy.seoulisland.game.GameCatalog;

/**
 * 3막 '서울 시민'의 콘텐츠 여권. 칸마다 서버 원장 한 줄(증빙 id)이 있어야 채워진다.
 *
 * <ul>
 *   <li>소급 인정: 여권이 생기기 전의 원장도 인정한다 (보상이 없는 기록이라 중복 지급이 생기지 않는다).</li>
 *   <li>정상 종료만: 완주 못 함(DNF) · 중도 이탈 · 잠수 · 다시 시작으로 닫힌 판은 인정하지 않는다.</li>
 *   <li>멱등: (player_id,item_code) 기본 키 + ON CONFLICT DO NOTHING. 몇 번을 불러도 첫 증빙만 남는다.</li>
 *   <li>카지노는 한 판 체험만 본다 (승패 · 수익 무관).</li>
 * </ul>
 * 아직 서버 원장이 없는 체험(수상택시 · 협동 건설의 개인 기여 원장)은 다른 증빙으로 대신하고 TODO 로 남긴다.
 */
@Service
public class ContentPassportService {
    /** 명소 발견 칸: 이만큼 (등록된 장소가 더 적으면 전부). */
    static final int LANDMARK_TARGET = 10;
    /** 배틀로얄 잠수 판정: 이보다 짧게 살아남은 판은 정상 참가로 보지 않는다 (초). */
    static final int BATTLE_MIN_SURVIVED_SECONDS = 60;
    static final Map<String, String> AREA_TITLES = Map.of(
            "MOVE", "이동", "LIFE", "생활", "MINIGAME", "미니게임", "DRIVE", "운전", "SOCIAL", "소셜 경기",
            "COMBAT", "전투", "COOP", "협동", "CASINO", "카지노", "ECONOMY", "경제", "EXPLORE", "탐험");
    private static final String C_GAMES_SQL = String.join(",", GameCatalog.all().values().stream()
            .filter(g -> g.solo() && g.tier() == ContentTier.C).map(g -> "'" + g.id() + "'").toList());

    private final JdbcClient db;

    public ContentPassportService(JdbcClient db) {
        this.db = db;
    }

    public record Item(String code, String area, String areaTitle, String title, String objective, boolean required,
            boolean done, Instant completedAt, String evidenceType) {}

    public record ActView(String code, String title, String goal, String status, boolean planned) {}

    public record Passport(String act, String actTitle, boolean epilogueChallenge, int requiredDone, int requiredTotal,
            boolean complete, List<Item> items, List<ActView> acts) {}

    private record Evidence(String type, String id) {}

    @Transactional
    public Passport get(UUID playerId) {
        reconcile(playerId);
        Story story = story(playerId);
        Campaign campaign = campaign(playerId);
        List<Item> items = db.sql("""
                SELECT i.code,i.area,i.title,i.objective,i.required,e.completed_at,e.evidence_type
                  FROM content_passport_items i
                  LEFT JOIN player_passport_entries e ON e.item_code=i.code AND e.player_id=?
                 ORDER BY i.sort_order
                """).param(playerId).query((rs, n) -> {
                    Timestamp at = rs.getTimestamp(6);
                    return new Item(rs.getString(1), rs.getString(2), AREA_TITLES.getOrDefault(rs.getString(2), rs.getString(2)),
                            rs.getString(3), rs.getString(4), rs.getBoolean(5), at != null,
                            at == null ? null : at.toInstant(), rs.getString(7));
                }).list();
        int total = (int) items.stream().filter(Item::required).count();
        int done = (int) items.stream().filter(i -> i.required() && i.done()).count();
        String act = story == null ? "PROLOGUE" : MainStoryCampaign.actOf(story.chapter(), story.status(), campaign == null ? null : campaign.act());
        String title = "FREE_PLAY".equals(act) ? "자유 플레이" : MainStoryCampaign.act(act).title();
        List<ActView> acts = MainStoryCampaign.ACTS.stream().map(a -> new ActView(a.code(), a.title(), a.goal(),
                MainStoryCampaign.statusOf(a.code(), act), a.planned())).toList();
        return new Passport(act, title, campaign != null && campaign.epilogue(), done, total, total > 0 && done == total, items, acts);
    }

    /**
     * 원장을 보고 빈 칸을 채운다. 6장을 끝낸 계정은 캠페인 행을 만들고,
     * 3막에서 필수 칸을 모두 채우면 4막으로 넘긴다 (한 번만 · 되돌리지 않음).
     */
    @Transactional
    public void reconcile(UUID playerId) {
        List<String> missing = db.sql("""
                SELECT i.code FROM content_passport_items i
                 WHERE NOT EXISTS(SELECT 1 FROM player_passport_entries e WHERE e.player_id=? AND e.item_code=i.code)
                """).param(playerId).query(String.class).list();
        for (String code : missing) {
            Evidence evidence = evidence(playerId, code);
            if (evidence == null) continue;
            db.sql("""
                    INSERT INTO player_passport_entries(player_id,item_code,evidence_type,evidence_id)
                    VALUES (?,?,?,?) ON CONFLICT (player_id,item_code) DO NOTHING
                    """).params(playerId, code, evidence.type(), evidence.id()).update();
        }
        Story story = story(playerId);
        if (story == null || !"COMPLETED".equals(story.status())) return;
        db.sql("""
                INSERT INTO main_story_campaign(player_id,act,started_at,act_started_at)
                SELECT player_id,'ACT3',COALESCE(completed_at,now()),COALESCE(completed_at,now())
                  FROM main_story_progress WHERE player_id=?
                ON CONFLICT (player_id) DO NOTHING
                """).param(playerId).update();
        if (requiredComplete(playerId)) {
            db.sql("UPDATE main_story_campaign SET act='ACT4',act_started_at=now(),updated_at=now() WHERE player_id=? AND act='ACT3'")
                    .param(playerId).update();
        }
    }

    private boolean requiredComplete(UUID playerId) {
        return db.sql("""
                SELECT NOT EXISTS(SELECT 1 FROM content_passport_items i WHERE i.required
                   AND NOT EXISTS(SELECT 1 FROM player_passport_entries e WHERE e.player_id=? AND e.item_code=i.code))
                """).param(playerId).query(Boolean.class).single();
    }

    private Evidence evidence(UUID id, String code) {
        return switch (code) {
            case "MOVE_SUBWAY" -> first("SUBWAY_RIDE", """
                    SELECT step_code FROM main_story_step_completions WHERE player_id=? AND step_code='SUBWAY_RIDE'
                    """, id);
            // TODO 수상택시는 아직 서버 원장이 없다 — 생기면 여기에 UNION 으로 더한다.
            case "MOVE_TAXI" -> first("TAXI_FARE", """
                    SELECT id::text FROM coin_transactions WHERE player_id=? AND reason_type='TAXI_FARE' AND amount<0
                     ORDER BY created_at LIMIT 1
                    """, id);
            case "LIFE_DELIVERY" -> first("QUEST_REWARD", """
                    SELECT ct.id::text FROM coin_transactions ct
                      JOIN quest_runs qr ON qr.id=ct.reason_id
                      JOIN quest_definitions q ON q.id=qr.quest_definition_id
                     WHERE ct.player_id=? AND ct.reason_type='QUEST_REWARD' AND ct.amount>0 AND q.code LIKE '%DELIVERY%'
                     ORDER BY ct.created_at LIMIT 1
                    """, id);
            case "LIFE_FISH_SALE" -> reason(id, "FISH_SALE");
            case "LIFE_FARM_SALE" -> reason(id, "FARM_CROP_SELL");
            case "MINIGAME_THREE" -> C_GAMES_SQL.isEmpty() ? null : first("MINIGAME_RUNS", """
                    SELECT left(string_agg(game_id, ',' ORDER BY game_id), 80) FROM (
                      SELECT DISTINCT game_id FROM minigame_runs
                       WHERE player_id=? AND status='ACCEPTED' AND game_id IN (%s)) g
                    HAVING count(*)>=3
                    """.formatted(C_GAMES_SQL), id);
            case "DRIVE_KART" -> first("KART", """
                    SELECT id::text FROM (
                      SELECT id,created_at FROM kart_races WHERE player_id=? AND NOT dnf
                      UNION ALL SELECT id,created_at FROM kart_room_results WHERE player_id=? AND NOT dnf) k
                     ORDER BY created_at LIMIT 1
                    """, id, id);
            case "DRIVE_RACE" -> first("RACING_RESULT", """
                    SELECT id::text FROM racing_results WHERE player_id=? AND NOT dnf ORDER BY created_at LIMIT 1
                    """, id);
            case "DRIVE_F1" -> first("F1_LAP", """
                    SELECT id::text FROM f1_race_laps WHERE reporter_id=? AND source='SELF' AND verified ORDER BY created_at LIMIT 1
                    """, id);
            case "SOCIAL_MATCH" -> first("ROOM_RESULT", """
                    SELECT ref FROM (
                      SELECT 'duckboat:'||id AS ref,created_at FROM duckboat_room_results WHERE player_id=? AND NOT dnf AND NOT bot_finished
                      UNION ALL SELECT 'soccer:'||match_id,created_at FROM soccer_match_results
                       WHERE player_id=? AND result IN ('WIN','DRAW','LOSS')) r
                     ORDER BY created_at LIMIT 1
                    """, id, id);
            case "COMBAT_SURVIVAL" -> first("SURVIVAL_RUN", """
                    SELECT p.run_id::text FROM survival_run_players p JOIN survival_runs r ON r.id=p.run_id
                     WHERE p.player_id=? AND p.eligible ORDER BY r.finished_at LIMIT 1
                    """, id);
            case "COMBAT_BATTLE" -> first("BATTLE_MATCH", """
                    SELECT r.match_id::text FROM battle_results r JOIN battle_matches m ON m.id=r.match_id
                     WHERE r.player_id=? AND m.status='finished' AND r.survived>=?
                     ORDER BY m.finished_at LIMIT 1
                    """, id, BATTLE_MIN_SURVIVED_SECONDS);
            // TODO 협동 건설은 개인 기여 원장이 따로 없어 정산 작업(COOP_REWARD)으로 대신한다.
            case "COOP_ONE" -> first("COOP", """
                    SELECT ref FROM (
                      SELECT 'coop:'||id AS ref,created_at FROM business_operations
                       WHERE actor_player_id=? AND operation_type='COOP_REWARD' AND status='COMMITTED'
                      UNION ALL SELECT 'survival:'||r.id,r.finished_at FROM survival_run_players p JOIN survival_runs r ON r.id=p.run_id
                       WHERE p.player_id=? AND p.eligible AND r.mode='coop') c
                     ORDER BY created_at LIMIT 1
                    """, id, id);
            case "CASINO_TRY" -> first("CASINO_ROUND", """
                    SELECT ref FROM (
                      SELECT 'slot:'||id AS ref,created_at AS at FROM casino_spins WHERE player_id=?
                      UNION ALL SELECT 'blackjack:'||round_id,settled_at FROM casino_blackjack_round_players
                       WHERE player_id=? AND settled_at IS NOT NULL AND wager IS NOT NULL
                      UNION ALL SELECT 'roulette:'||round_id,settled_at FROM casino_roulette_round_players
                       WHERE player_id=? AND settled_at IS NOT NULL AND wager IS NOT NULL) c
                     ORDER BY at LIMIT 1
                    """, id, id, id);
            case "ECONOMY_MARKET" -> reason(id, "MARKET_SELL");
            case "ECONOMY_PROPERTY" -> reason(id, "PROPERTY_INCOME");
            case "EXPLORE_LANDMARKS" -> first("PLACE_DISCOVERIES", """
                    SELECT count(*)::text FROM player_place_discoveries d
                      JOIN story_discoverable_places s ON s.place_code=d.place_code
                     WHERE d.player_id=?
                    HAVING count(*)>=LEAST(?, (SELECT count(*) FROM story_discoverable_places)) AND count(*)>0
                    """, id, LANDMARK_TARGET);
            default -> null;
        };
    }

    private Evidence reason(UUID id, String reason) {
        return first(reason, """
                SELECT id::text FROM coin_transactions WHERE player_id=? AND reason_type=? AND amount>0
                 ORDER BY created_at LIMIT 1
                """, id, reason);
    }

    private Evidence first(String type, String sql, Object... params) {
        return db.sql(sql).params(params).query(String.class).optional()
                .filter(value -> !value.isBlank()).map(value -> new Evidence(type, value)).orElse(null);
    }

    private record Story(int chapter, String status) {}

    private record Campaign(String act, boolean epilogue) {}

    private Story story(UUID id) {
        return db.sql("SELECT current_chapter,status FROM main_story_progress WHERE player_id=?").param(id)
                .query((rs, n) -> new Story(rs.getInt(1), rs.getString(2))).optional().orElse(null);
    }

    private Campaign campaign(UUID id) {
        return db.sql("SELECT act,epilogue_challenge FROM main_story_campaign WHERE player_id=?").param(id)
                .query((rs, n) -> new Campaign(rs.getString(1), rs.getBoolean(2))).optional().orElse(null);
    }
}
