package com.ssafy.seoulisland.story;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.game.ContentTier;
import com.ssafy.seoulisland.game.GameCatalog;
import com.ssafy.seoulisland.mvp.CustomizationCatalog;

import tools.jackson.databind.JsonNode;

/**
 * 3막 '서울 시민'의 콘텐츠 스탬프. 칸마다 서버 원장 한 줄(증빙 id)이 있어야 채워진다.
 *
 * <ul>
 *   <li>소급 인정: 여권이 생기기 전의 원장도 인정한다 (보상이 없는 기록이라 중복 지급이 생기지 않는다).</li>
 *   <li>정상 종료만: 완주 못 함(DNF) · 중도 이탈 · 잠수 · 다시 시작으로 닫힌 판은 인정하지 않는다.</li>
 *   <li>멱등: (player_id,item_code) 기본 키 + ON CONFLICT DO NOTHING. 몇 번을 불러도 첫 증빙만 남는다.</li>
 *   <li>카지노는 한 판 체험만 본다 (승패 · 수익 무관).</li>
 * </ul>
 * 혼자 들어온 사람도 막히지 않게 봇 · 혼자 시작 경로를 인정한다 (6단계):
 * 배틀로얄은 봇 연습 경기(보통 이상, 서버 판정), 협동 건설은 1인 시작, 오리배는 봇이 채운 방, 서바이벌은 솔로 모드.
 * 수상택시는 브라우저 안에서만 도는 이동이라 서버 원장이 없다 — 이동 칸은 서버가 요금을 다시 계산한 택시로 판정한다.
 */
@Service
public class ContentPassportService {
    /** 명소 발견 칸: 이만큼 (등록된 장소가 더 적으면 전부). */
    static final int LANDMARK_TARGET = 10;
    /** 배틀로얄 잠수 판정 (engaged 열이 생기기 전 결과만): 이보다 짧게 살아남은 판은 정상 참가로 보지 않는다 (초). */
    static final int BATTLE_MIN_SURVIVED_SECONDS = 60;
    /**
     * 배틀로얄 정상 경기: 끝난 경기 · 나가지 않음 · 잠수 아님(총을 줍거나 쏘거나 피해를 줌).
     * 봇 연습 경기는 보통 · 어려움만. 결과 열: ref, placement, participants, at. 5막 판정({@link #battleRecord})도 같은 기준이다.
     */
    static final String NORMAL_BATTLES_SQL = """
            SELECT 'battle:'||r.match_id AS ref, r.placement, (SELECT count(*) FROM battle_results x WHERE x.match_id=r.match_id) AS participants,
                   m.finished_at AS at
              FROM battle_results r JOIN battle_matches m ON m.id=r.match_id
             WHERE r.player_id=:p AND m.status='finished' AND NOT r.left_match AND COALESCE(r.engaged, r.survived>=%d)
            UNION ALL
            SELECT 'practice:'||match_id, placement, participants, finished_at FROM battle_practice_results
             WHERE player_id=:p AND difficulty IN ('normal','hard') AND engaged AND NOT left_match
            """.formatted(BATTLE_MIN_SURVIVED_SECONDS);
    static final Map<String, String> AREA_TITLES = Map.ofEntries(
            Map.entry("MOVE", "이동"), Map.entry("LIFE", "생활"), Map.entry("MINIGAME", "미니게임"), Map.entry("DRIVE", "운전"),
            Map.entry("SOCIAL", "소셜 경기"), Map.entry("COMBAT", "전투"), Map.entry("COOP", "협동"), Map.entry("CASINO", "카지노"),
            Map.entry("ECONOMY", "경제"), Map.entry("EXPLORE", "탐험"), Map.entry("STYLE", "꾸미기"));
    /**
     * 3막 현재 목표: 칸마다 길 안내(프론트 guideMainStoryJob 종류)와 혼자 할 때의 경로.
     * 승패 · 수익은 어떤 칸도 요구하지 않는다 — 정상으로 끝까지 마친 판이면 된다.
     */
    record Guide(String guide, String soloHint) {}

    static final Map<String, Guide> GUIDES = Map.ofEntries(
            Map.entry("MOVE_SUBWAY", new Guide("subway", null)),
            Map.entry("MOVE_TAXI", new Guide(null, "휴대폰 택시 앱에서 목적지를 골라 한 번 타 보세요.")),
            Map.entry("LIFE_DELIVERY", new Guide("delivery", null)),
            Map.entry("LIFE_FISH_SALE", new Guide("fishing", null)),
            Map.entry("LIFE_FARM_SALE", new Guide("market_booth", null)),
            Map.entry("MINIGAME_THREE", new Guide("minigame", "아직 안 해 본 C급 미니게임을 골라 끝까지 해 보세요.")),
            Map.entry("DRIVE_KART", new Guide("game:kart", "혼자 하는 카트 레이스도 완주하면 인정돼요.")),
            Map.entry("DRIVE_RACE", new Guide("game:racing", "혼자 하는 레이스도 완주하면 인정돼요.")),
            Map.entry("DRIVE_F1", new Guide("game:f1", "F1 트랙에서 혼자 검증된 랩 하나면 돼요.")),
            Map.entry("SOCIAL_MATCH", new Guide("duckboat", "오리배는 빈자리를 봇이 채워 혼자서도 끝까지 달릴 수 있어요. 중간에 나가면 인정되지 않아요.")),
            Map.entry("COMBAT_SURVIVAL", new Guide("game:survival", "솔로 모드로 혼자 해도 돼요. 30초 이상 직접 싸워야 인정돼요.")),
            Map.entry("COMBAT_BATTLE", new Guide("game:battleroyale", "사람이 모이지 않으면 봇 연습(보통 이상)도 인정돼요. 총을 줍고 끝까지 싸워야 하고, 중간에 나가면 인정되지 않아요.")),
            Map.entry("COOP_ONE", new Guide(null, "협동 건설은 혼자서도 시작할 수 있어요. 자재를 한 번이라도 나르면 인정돼요.")),
            Map.entry("CASINO_TRY", new Guide("casino", "한 판만 해 보면 돼요. 잃어도 인정되고, 이기거나 돈을 벌 필요는 없어요.")),
            Map.entry("ECONOMY_MARKET", new Guide(null, "장터에 물건을 올려 두면 다른 주민이 사 갈 때 인정돼요.")),
            Map.entry("ECONOMY_PROPERTY", new Guide("realty", "내 부동산의 수익을 한 번 수령해 보세요.")),
            Map.entry("EXPLORE_LANDMARKS", new Guide(null, "큰 지도에서 아직 안 가 본 명소를 찾아가 보세요.")),
            Map.entry("STYLE_HAIR", new Guide("salon", "동물 캐릭터는 헤어를 못 하니 뷰티 성형외과에서 눈 · 코 · 입 하나를 사도 인정돼요.")),
            Map.entry("STYLE_OUTFIT", new Guide("boutique", "옷 · 모자 · 신발 · 액세서리 무엇이든 하나 사면 돼요.")),
            Map.entry("STYLE_HOME", new Guide("homedecor", "집에 가구를 하나 놓아도 인정돼요.")));
    /** 꾸미기 칸: 돈 주고 사는 치장 아이템 (보상 전용 · 공짜 제외). customization.json kind → 가게 (NewShopItemsNotice.outfitShop 와 같음) */
    static final Set<String> NOT_OUTFIT_KINDS = Set.of("hair", "face", "furniture");
    static final List<String> HOME_DECOR_OPERATIONS = List.of("HOME_WALLPAPER", "HOME_FLOOR", "HOME_DOOR", "HOME_STAIRS", "HOME_WINDOW");
    private static final String C_GAMES_SQL = String.join(",", GameCatalog.all().values().stream()
            .filter(g -> g.solo() && g.tier() == ContentTier.C).map(g -> "'" + g.id() + "'").toList());

    private final JdbcClient db;

    private StoryActGates gates;

    private CustomizationCatalog outfits;

    public ContentPassportService(JdbcClient db) {
        this.db = db;
    }

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void gates(StoryActGates gates) {
        this.gates = gates;
    }

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void outfits(CustomizationCatalog outfits) {
        this.outfits = outfits;
    }

    /** guide: 길 안내 종류 (GUIDES · 지도에 아직 안 한 칸 표시용, 없으면 null) */
    public record Item(String code, String area, String areaTitle, String title, String objective, boolean required,
            boolean done, Instant completedAt, String evidenceType, String guide) {}

    public record ActView(String code, String title, String goal, String status, boolean planned) {}

    /** 다음에 채울 필수 칸 (여권 순서). 모두 채웠으면 null */
    public record NextGoal(String code, String areaTitle, String title, String objective, String guide, String soloHint) {}

    public record Passport(String act, String actTitle, boolean epilogueChallenge, int requiredDone, int requiredTotal,
            boolean complete, List<Item> items, List<ActView> acts, NextGoal nextGoal) {}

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
                            at == null ? null : at.toInstant(), rs.getString(7),
                            GUIDES.getOrDefault(rs.getString(1), new Guide(null, null)).guide());
                }).list();
        int total = (int) items.stream().filter(Item::required).count();
        int done = (int) items.stream().filter(i -> i.required() && i.done()).count();
        String act = story == null ? "PROLOGUE" : MainStoryCampaign.actOf(story.chapter(), story.status(), campaign == null ? null : campaign.act());
        String title = "FREE_PLAY".equals(act) ? "자유 플레이" : MainStoryCampaign.act(act).title();
        List<ActView> acts = MainStoryCampaign.ACTS.stream().map(a -> new ActView(a.code(), a.title(), a.goal(),
                MainStoryCampaign.statusOf(a.code(), act), a.planned())).toList();
        NextGoal next = items.stream().filter(i -> i.required() && !i.done()).findFirst().map(i -> {
            Guide guide = GUIDES.getOrDefault(i.code(), new Guide(null, null));
            return new NextGoal(i.code(), i.areaTitle(), i.title(), i.objective(), guide.guide(), guide.soloHint());
        }).orElse(null);
        return new Passport(act, title, campaign != null && campaign.epilogue(), done, total, total > 0 && done == total, items, acts, next);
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
        if ((gates == null || gates.allowsEntry("ACT4")) && requiredComplete(playerId)) {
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
                    SELECT step_code FROM main_story_step_completions WHERE player_id=?
                       AND (step_code='SUBWAY_RIDE' OR (step_code='RIDE_TO_BORI' AND evidence_json->>'source'='subway'))
                       AND evidence_json->>'reviewSkip' IS NULL
                    """, id);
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
            case "COMBAT_BATTLE" -> db.sql("SELECT ref FROM (" + NORMAL_BATTLES_SQL + ") b ORDER BY at LIMIT 1").param("p", id)
                    .query(String.class).optional().map(ref -> new Evidence("BATTLE_MATCH", ref)).orElse(null);
            // 협동 건설: 개인 기여 원장(기여 > 0, 스스로 나가지 않음). 원장이 없는 예전 판은 보상 지급 작업(기여자만 받음)으로 소급한다.
            case "COOP_ONE" -> first("COOP", """
                    SELECT ref FROM (
                      SELECT 'coop:'||session_id AS ref,created_at FROM coop_session_results
                       WHERE player_id=? AND score>0 AND left_reason<>'VOLUNTARY'
                      UNION ALL SELECT o.idempotency_key,o.created_at FROM business_operations o
                       WHERE o.actor_player_id=? AND o.operation_type='COOP_REWARD' AND o.status='COMMITTED'
                         AND NOT EXISTS(SELECT 1 FROM coop_session_results c
                          WHERE c.player_id=o.actor_player_id AND 'coop:'||c.session_id=o.idempotency_key)
                      UNION ALL SELECT 'survival:'||r.id,r.finished_at FROM survival_run_players p JOIN survival_runs r ON r.id=p.run_id
                       WHERE p.player_id=? AND p.eligible AND r.mode='coop') c
                     ORDER BY created_at LIMIT 1
                    """, id, id, id);
            case "CASINO_TRY" -> first("CASINO_ROUND", """
                    SELECT ref FROM (
                      SELECT 'slot:'||id AS ref,created_at AS at FROM casino_spins WHERE player_id=?
                      UNION ALL SELECT 'blackjack:'||round_id,settled_at FROM casino_blackjack_round_players
                       WHERE player_id=? AND settled_at IS NOT NULL AND wager IS NOT NULL
                      UNION ALL SELECT 'roulette:'||round_id,settled_at FROM casino_roulette_round_players
                       WHERE player_id=? AND settled_at IS NOT NULL AND wager IS NOT NULL
                      UNION ALL SELECT 'poker:'||id,settled_at FROM casino_escrows
                       WHERE player_id=? AND game='poker' AND status='SETTLED' AND final_chips<>buy_in_chips) c
                     ORDER BY at LIMIT 1
                    """, id, id, id, id);
            case "ECONOMY_MARKET" -> reason(id, "MARKET_SELL");
            case "ECONOMY_PROPERTY" -> reason(id, "PROPERTY_INCOME");
            case "EXPLORE_LANDMARKS" -> first("PLACE_DISCOVERIES", """
                    SELECT count(*)::text FROM player_place_discoveries d
                      JOIN story_discoverable_places s ON s.place_code=d.place_code
                     WHERE d.player_id=?
                    HAVING count(*)>=LEAST(?, (SELECT count(*) FROM story_discoverable_places)) AND count(*)>0
                    """, id, LANDMARK_TARGET);
            case "STYLE_HAIR" -> stock(id, i -> "hair".equals(i.path("kind").asText())) instanceof Evidence hair ? hair
                    : animal(id) ? stock(id, i -> "face".equals(i.path("kind").asText())) : null;
            case "STYLE_OUTFIT" -> stock(id, i -> !NOT_OUTFIT_KINDS.contains(i.path("kind").asText()));
            case "STYLE_HOME" -> first("HOME_DECOR", """
                    SELECT ref FROM (
                      SELECT 'furniture:'||pa.id AS ref,pa.created_at AS at FROM placed_assets pa
                        JOIN space_instances si ON si.id=pa.space_id JOIN owned_assets oa ON oa.id=si.property_asset_id
                       WHERE oa.owner_player_id=:p
                      UNION ALL SELECT 'decor:'||o.id,o.created_at FROM business_operations o
                       WHERE o.actor_player_id=:p AND o.operation_type IN (:ops) AND o.status='COMMITTED') d
                     ORDER BY at LIMIT 1
                    """, Map.of("p", id, "ops", HOME_DECOR_OPERATIONS));
            default -> null;
        };
    }

    /** 내가 산 치장 아이템 중 filter 에 맞는 첫 칸 (가격 > 0 · 보상 전용 아님). customization_stock 에는 산 시각이 없어 아이템 id 로 남긴다 */
    private Evidence stock(UUID id, java.util.function.Predicate<JsonNode> filter) {
        if (outfits == null) return null;
        List<String> codes = outfits.all().stream()
                .filter(i -> i.path("price").asLong(0) > 0 && !i.path("reward").asBoolean(false) && filter.test(i))
                .map(i -> i.path("id").asText()).toList();
        if (codes.isEmpty()) return null;
        return db.sql("SELECT item_code FROM customization_stock WHERE player_id=:p AND item_code IN (:codes) ORDER BY item_code LIMIT 1")
                .param("p", id).param("codes", codes).query(String.class).optional()
                .map(code -> new Evidence("CUSTOMIZATION_STOCK", code)).orElse(null);
    }

    /** 사람이 아닌 캐릭터 (헤어 아이템을 못 씀) */
    private boolean animal(UUID id) {
        return db.sql("SELECT COALESCE(base_look->>'type','human')<>'human' FROM player_customization WHERE player_id=?").param(id)
                .query(Boolean.class).optional().orElse(false);
    }

    private Evidence first(String type, String sql, Map<String, Object> params) {
        return db.sql(sql).params(params).query(String.class).optional()
                .filter(value -> !value.isBlank()).map(value -> new Evidence(type, value)).orElse(null);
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
