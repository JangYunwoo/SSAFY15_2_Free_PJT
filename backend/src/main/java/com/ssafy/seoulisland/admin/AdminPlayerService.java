package com.ssafy.seoulisland.admin;

import com.ssafy.seoulisland.agent.AgentAccounts;
import com.ssafy.seoulisland.economy.CoinReasonType;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mail.MailService;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;
import com.ssafy.seoulisland.mvp.BusinessOperations.Result;
import com.ssafy.seoulisland.mvp.QuestService;
import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

/**
 * 관리자 유저 조회 · 코인 지급과 회수 (docs/designs/admin-console.md §3, §5).
 *
 * <p>코인은 원장({@code coin_transactions}, 사유 {@code ADMIN_ADJUSTMENT})으로만 움직인다. 잔액을 직접 고치지 않는다.
 * 같은 Idempotency-Key 로 두 번 눌러도 한 번만 반영된다.
 */
@Service
public class AdminPlayerService {

    private static final int SEARCH_LIMIT = 50;
    private static final int TITLE_MAX_LENGTH = 20;
    private static final Pattern TITLE_COLOR = Pattern.compile("^#[0-9A-Fa-f]{6}$");
    /**
     * 실험 계정: 계정 유형(accounts.account_type)이 GUEST_BOT · TEST_ACCOUNT 인 것. 닉네임 모양으로 추정하지 않는다
     * (유형은 계정을 만들 때 서버가 정한다 — V20261107113352__account_types_agent_admin_dialogue.sql).
     */
    private static final String EXPERIMENT_ACCOUNT = "(a.account_type IN ('GUEST_BOT', 'TEST_ACCOUNT'))";

    private final JdbcClient db;
    private final BusinessOperations operations;
    private final AdminAuditLog audit;
    private final MailService mail;
    private final JsonMapper json;
    private final ObjectProvider<Island> island;
    private final AdminMainStoryService mainStory;
    private final AgentAccounts agents;

    public AdminPlayerService(JdbcClient db, BusinessOperations operations, AdminAuditLog audit, MailService mail,
                              JsonMapper json, ObjectProvider<Island> island, AdminMainStoryService mainStory,
                              AgentAccounts agents) {
        this.island = island;
        this.agents = agents;
        this.db = db;
        this.operations = operations;
        this.audit = audit;
        this.mail = mail;
        this.json = json;
        this.mainStory = mainStory;
    }

    /** 목록 거르기 (계정 상태 · 접속 · 가입일): 계정 유형과 따로 고른다 ({@link AccountTypes}). */
    private static final Map<String, String> FILTERS = Map.of(
            "online", "a.status = 'ACTIVE' AND EXISTS(SELECT 1 FROM play_sessions s WHERE s.player_id = p.id AND s.ended_at IS NULL)",
            "new", "a.status = 'ACTIVE' AND p.created_at >= now() - interval '7 days'",
            "beta", "a.status = 'ACTIVE' AND p.beta_tester",
            "suspended", "a.status = 'SUSPENDED'",
            "deleted", "a.status = 'DELETED'",
            "all", "TRUE");
    /** 목록 순서: 최근 가입 · 오래된 가입 · 잔액 많은 순 · 최근 접속 순 */
    private static final Map<String, String> SORTS = Map.of(
            "recent", "p.created_at DESC, p.id DESC",
            "oldest", "p.created_at ASC, p.id ASC",
            "coin", "p.coin_balance DESC, p.created_at DESC, p.id DESC",
            "seen", "last_seen DESC NULLS LAST, p.created_at DESC, p.id DESC");

    /**
     * 유저 목록. 검색어가 없으면 활성 계정을 {@code sort} 순서로 {@link #SEARCH_LIMIT} 명씩 ({@code offset} 부터).
     * 검색어는 닉네임 일부 · 로그인 id(GitLab id 포함) · 플레이어 id · 섬 공개 번호(지금 섬에 있는 사람만).
     */
    @Transactional(readOnly = true)
    public Map<String, Object> search(String q, String filter, String sort, int offset) {
        return search(q, null, filter, sort, offset);
    }

    /** {@code type}: REAL_USER(기본) · AI_AGENT · ADMIN · TEST(GUEST_BOT + TEST_ACCOUNT) · ALL */
    @Transactional(readOnly = true)
    public Map<String, Object> search(String q, String type, String filter, String sort, int offset) {
        String query = q == null ? "" : q.strip();
        List<String> where = new ArrayList<>();
        List<Object> params = new ArrayList<>();
        UUID id = null;
        if (!query.isEmpty()) {
            id = uuidOrNull(query);
            if (id == null && query.matches("m[0-9a-z]{10}")) {
                Island live = island.getIfAvailable();
                id = live == null ? null : live.playerIdByPublicId(query);
            }
            where.add("(p.id = ? OR p.nickname ILIKE ? OR p.account_id IN (SELECT account_id FROM auth_identities WHERE provider_subject = ?))");
            params.add(id);
            params.add(likeOrNull(query));
            params.add(query);
        }
        AccountTypes.View view = AccountTypes.view(type, filter);
        where.add(view.typeCondition());
        String condition = FILTERS.get(view.filter());
        where.add(condition == null ? (view.experiment() ? "a.status <> 'DELETED'" : "a.status = 'ACTIVE'") : condition);
        String order = SORTS.getOrDefault(sort == null ? "" : sort, SORTS.get("recent"));
        String fromWhere = " FROM players p JOIN accounts a ON a.id = p.account_id WHERE " + String.join(" AND ", where);
        long totalElements = db.sql("SELECT count(*)" + fromWhere).params(params).query(Long.class).single();
        params.add(SEARCH_LIMIT + 1);
        params.add(Math.max(0, offset));
        String searchSql = """
                SELECT p.id, p.nickname, p.coin_balance, p.created_at, p.beta_tester, a.status, a.role, a.account_type,
                       %s AS experiment_account,
                       EXISTS(SELECT 1 FROM play_sessions s WHERE s.player_id = p.id AND s.ended_at IS NULL) AS online,
                       (SELECT max(s.started_at) FROM play_sessions s WHERE s.player_id = p.id) AS last_seen
                  FROM players p JOIN accounts a ON a.id = p.account_id
                """.formatted(EXPERIMENT_ACCOUNT) + (where.isEmpty() ? "" : " WHERE " + String.join(" AND ", where))
                + " ORDER BY " + order + " LIMIT ? OFFSET ?";
        List<Map<String, Object>> rows = db.sql(searchSql).params(params).query((rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", rs.getObject("id", UUID.class));
                    m.put("nickname", rs.getString("nickname"));
                    m.put("coinBalance", Long.toString(rs.getLong("coin_balance")));
                    m.put("createdAt", rs.getTimestamp("created_at").toInstant().toString());
                    Timestamp seen = rs.getTimestamp("last_seen");
                    m.put("lastSeenAt", seen == null ? null : seen.toInstant().toString());
                    m.put("status", rs.getString("status"));
                    m.put("role", rs.getString("role"));
                    m.put("accountType", rs.getString("account_type"));
                    m.put("experimentAccount", rs.getBoolean("experiment_account"));
                    m.put("betaTester", rs.getBoolean("beta_tester"));
                    m.put("online", rs.getBoolean("online"));
                    return m;
                }).list();
        boolean more = rows.size() > SEARCH_LIMIT;
        if (id != null) {
            UUID exact = id;
            rows.sort((x, y) -> Boolean.compare(exact.equals(y.get("id")), exact.equals(x.get("id"))));
        }
        return Map.of(
                "accountType", view.type(),
                "players", more ? rows.subList(0, SEARCH_LIMIT) : rows,
                "hasMore", more,
                "page", Math.max(0, offset) / SEARCH_LIMIT + 1,
                "pageSize", SEARCH_LIMIT,
                "totalElements", totalElements,
                "totalPages", (totalElements + SEARCH_LIMIT - 1) / SEARCH_LIMIT,
                "summary", summary(),
                "updatedAt", Instant.now().toString());
    }

    /**
     * 관리자 회원 화면 상단 현황: 계정 유형별로 따로 센다 (한 계정은 한 유형에만 들어가 중복 집계가 없다).
     * 활성 · 접속은 ACTIVE 계정만, 삭제는 유형과 상관없이 따로. 옛 화면이 읽는 키(activeUsers …)도 같이 준다.
     */
    Map<String, Object> summary() {
        Map<String, Map<String, Long>> byType = new LinkedHashMap<>();
        for (String t : AccountTypes.ALL) byType.put(t, new LinkedHashMap<>(Map.of("active", 0L, "online", 0L, "deleted", 0L, "total", 0L)));
        db.sql("""
                SELECT a.account_type,
                       count(*) FILTER (WHERE a.status = 'ACTIVE') AS active,
                       count(*) FILTER (WHERE a.status = 'ACTIVE' AND EXISTS (
                           SELECT 1 FROM play_sessions s WHERE s.player_id = p.id AND s.ended_at IS NULL)) AS online,
                       count(*) FILTER (WHERE a.status = 'DELETED') AS deleted,
                       count(*) AS total
                  FROM players p JOIN accounts a ON a.id = p.account_id
                 GROUP BY a.account_type
                """).query((rs, i) -> byType.put(rs.getString(1), new LinkedHashMap<>(Map.of("active", rs.getLong(2), "online", rs.getLong(3),
                        "deleted", rs.getLong(4), "total", rs.getLong(5))))).list();
        long deleted = byType.values().stream().mapToLong(m -> m.get("deleted")).sum();
        long total = byType.values().stream().mapToLong(m -> m.get("total")).sum();
        long experiment = byType.get("GUEST_BOT").get("total") - byType.get("GUEST_BOT").get("deleted")
                + byType.get("TEST_ACCOUNT").get("total") - byType.get("TEST_ACCOUNT").get("deleted");
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("byType", byType);
        out.put("activeUsers", byType.get("REAL_USER").get("active"));
        out.put("activeAdmins", byType.get("ADMIN").get("active"));
        out.put("activeAgents", byType.get("AI_AGENT").get("active"));
        out.put("experimentAccounts", experiment);
        out.put("onlineUsers", byType.get("REAL_USER").get("online"));
        out.put("onlineAdmins", byType.get("ADMIN").get("online"));
        out.put("onlineAgents", byType.get("AI_AGENT").get("online"));
        out.put("deletedAccounts", deleted);
        out.put("totalAccounts", total);
        return out;
    }

    /**
     * 유저 한 화면 (server-scale-and-admin.md F-3): 지금(섬 실시간) · 기본 · 지갑(원장 50줄) · 활동(세션 20 · 기록 · 오늘 게임 보상)
     * · 신고 수 · 자산 수. 로그인 id 는 가려서 준다. 제재 이력은 {@code /sanctions} 에서 따로 읽는다.
     */
    @Transactional(readOnly = true)
    public Map<String, Object> detail(UUID playerId) {
        Map<String, Object> p = db.sql("""
                SELECT p.id, p.nickname, p.coin_balance, p.created_at, p.beta_tester, a.id AS account_id, a.status, a.role, a.account_type,
                       %s AS experiment_account,
                       (SELECT provider_subject FROM auth_identities ai WHERE ai.account_id = a.id ORDER BY ai.created_at LIMIT 1) AS login_id,
                       (SELECT provider FROM auth_identities ai WHERE ai.account_id = a.id ORDER BY ai.created_at LIMIT 1) AS login_provider,
                       EXISTS(SELECT 1 FROM play_sessions s WHERE s.player_id = p.id AND s.ended_at IS NULL) AS online
                  FROM players p JOIN accounts a ON a.id = p.account_id WHERE p.id = ?
                """.formatted(EXPERIMENT_ACCOUNT)).param(playerId).query((rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", rs.getObject("id", UUID.class));
                    m.put("nickname", rs.getString("nickname"));
                    m.put("coinBalance", Long.toString(rs.getLong("coin_balance")));
                    m.put("createdAt", rs.getTimestamp("created_at").toInstant().toString());
                    m.put("status", rs.getString("status"));
                    m.put("role", rs.getString("role"));
                    m.put("accountType", rs.getString("account_type"));
                    m.put("experimentAccount", rs.getBoolean("experiment_account"));
                    m.put("loginId", mask(rs.getString("login_id")));
                    m.put("loginProvider", rs.getString("login_provider"));
                    m.put("online", rs.getBoolean("online"));
                    m.put("betaTester", rs.getBoolean("beta_tester"));
                    return m;
                }).optional().orElseThrow(() -> new ApiProblem(404, "NOT_FOUND", "플레이어를 찾을 수 없어요."));

        // 지금: 섬 메모리에서 읽기만 (섬에 없으면 null). DB 의 online 은 세션 기록 기준이라 몇 초 늦을 수 있다
        Island live = island.getIfAvailable();
        p.put("publicId", live == null ? null : live.publicIdOf(playerId));
        p.put("live", live == null ? null : live.liveOf(playerId));
        p.put("customTitle", db.sql("SELECT title_text, color, color_target, effect, updated_at FROM player_custom_titles WHERE player_id = ?")
                .param(playerId).query((rs, i) -> Map.<String, Object>of(
                        "title", rs.getString("title_text"), "color", rs.getString("color"),
                        "colorTarget", rs.getString("color_target"),
                        "effect", rs.getString("effect"),
                        "updatedAt", rs.getTimestamp("updated_at").toInstant().toString())).optional().orElse(null));
        p.put("mainStory", mainStory.state(playerId));
        p.put("f1", db.sql("""
                SELECT EXISTS (SELECT 1 FROM owned_assets a JOIN vehicle_instances vi ON vi.owned_asset_id = a.id
                                WHERE a.owner_player_id = ? AND a.asset_type = 'VEHICLE' AND a.lifecycle_status = 'ACTIVE'
                                  AND vi.model_code = 'racing-f1')
                """).param(playerId).query(Boolean.class).single());

        p.put("ledger", db.sql("""
                SELECT id, amount, balance_after, reason_type, created_at FROM coin_transactions
                 WHERE player_id = ? ORDER BY created_at DESC, id DESC LIMIT 50
                """).param(playerId).query((rs, i) -> Map.<String, Object>of(
                        "id", rs.getObject("id", UUID.class), "amount", Long.toString(rs.getLong("amount")),
                        "balanceAfter", Long.toString(rs.getLong("balance_after")), "reasonType", rs.getString("reason_type"),
                        "createdAt", rs.getTimestamp("created_at").toInstant().toString())).list());
        // 세션마다 가장 오래 머문 장소
        p.put("sessions", db.sql("""
                SELECT s.started_at, s.ended_at, s.end_reason,
                       EXTRACT(EPOCH FROM (COALESCE(s.ended_at, now()) - s.started_at))::bigint AS seconds,
                       (SELECT v.place_kind || COALESCE(':' || v.place_ref, '') FROM place_visits v WHERE v.session_id = s.id
                         ORDER BY COALESCE(v.left_at, now()) - v.entered_at DESC LIMIT 1) AS top_place
                  FROM play_sessions s WHERE s.player_id = ? ORDER BY s.started_at DESC LIMIT 20
                """).param(playerId).query((rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("startedAt", rs.getTimestamp("started_at").toInstant().toString());
                    Timestamp ended = rs.getTimestamp("ended_at");
                    m.put("endedAt", ended == null ? null : ended.toInstant().toString());
                    m.put("endReason", rs.getString("end_reason"));
                    m.put("seconds", rs.getLong("seconds"));
                    m.put("place", rs.getString("top_place"));
                    return m;
                }).list());
        p.put("records", records(playerId));
        Timestamp dayStart = Timestamp.from(QuestService.periodStart(Instant.now()));
        p.put("todayGameRewards", db.sql("""
                SELECT COALESCE(SUM(amount), 0) AS total, count(*) AS n FROM coin_transactions
                 WHERE player_id = ? AND reason_type = 'GAME_REWARD' AND created_at >= ?
                """).params(playerId, dayStart).query((rs, i) -> Map.<String, Object>of(
                        "total", rs.getLong("total"), "count", rs.getLong("n"))).single());
        p.put("reports", db.sql("""
                SELECT (SELECT count(*) FROM player_reports WHERE target_player_id = ?) AS received,
                       (SELECT count(*) FROM player_reports WHERE target_player_id = ? AND status = 'OPEN') AS open,
                       (SELECT count(*) FROM player_reports WHERE reporter_player_id = ?) AS filed
                """).params(playerId, playerId, playerId).query((rs, i) -> Map.<String, Object>of(
                        "received", rs.getLong("received"), "open", rs.getLong("open"), "filed", rs.getLong("filed"))).single());
        p.put("assets", db.sql("""
                SELECT (SELECT count(*) FROM owned_assets WHERE owner_player_id = ? AND asset_type = 'VEHICLE' AND lifecycle_status = 'ACTIVE') AS ai_cars,
                       (SELECT count(*) FROM drawn_vehicles WHERE owner_player_id = ? AND deleted_at IS NULL AND vehicle_type = 'CAR') AS drawn_cars,
                       (SELECT count(*) FROM player_vehicle_models WHERE player_id = ?) AS bought_cars,
                       (SELECT count(*) FROM owned_assets WHERE owner_player_id = ? AND asset_type = 'PROPERTY' AND lifecycle_status = 'ACTIVE') AS houses,
                       (SELECT COALESCE(SUM(quantity), 0) FROM inventory_stacks WHERE player_id = ?) AS items,
                       (SELECT count(*) FROM npc_looks WHERE player_id = ? AND nickname IS NOT NULL) AS npc_nicknames
                """).params(playerId, playerId, playerId, playerId, playerId, playerId).query((rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("aiCars", rs.getLong("ai_cars"));
                    m.put("drawnCars", rs.getLong("drawn_cars"));
                    m.put("boughtCars", rs.getLong("bought_cars"));
                    m.put("houses", rs.getLong("houses"));
                    m.put("items", rs.getLong("items"));
                    m.put("npcNicknames", rs.getLong("npc_nicknames"));
                    return m;
                }).single());
        return p;
    }

    public record SetTitle(String title, String color, String colorTarget, String effect, String reason) {}
    public record RemoveTitle(String reason) {}

    /** 관리자 지정 칭호는 레이싱·개발 칭호보다 우선한다. */
    @Transactional
    public Map<String, Object> setTitle(UUID adminPlayerId, UUID playerId, SetTitle input, String ip) {
        if (input == null) throw new ApiProblem(400, "INVALID_TITLE", "칭호 내용을 입력해 주세요.");
        String title = input.title() == null ? "" : input.title().strip();
        String color = input.color() == null ? "" : input.color().strip();
        String colorTarget = input.colorTarget() == null ? "TITLE" : input.colorTarget().strip().toUpperCase(Locale.ROOT);
        String effect = input.effect() == null ? "NONE" : input.effect().strip().toUpperCase(Locale.ROOT);
        String reason = input.reason() == null ? "" : input.reason().strip();
        if (!colorTarget.equals("TITLE") && !colorTarget.equals("NAME"))
            throw new ApiProblem(400, "INVALID_COLOR_TARGET", "색 적용 대상은 칭호 또는 이름이어야 해요.");
        boolean nameOnly = title.isEmpty() && colorTarget.equals("NAME");
        if ((!nameOnly && title.isEmpty()) || title.codePointCount(0, title.length()) > TITLE_MAX_LENGTH)
            throw new ApiProblem(400, "INVALID_TITLE", "칭호는 1~20자로 입력하거나 이름만 꾸미기를 선택해 주세요.");
        if (!TITLE_COLOR.matcher(color).matches())
            throw new ApiProblem(400, "INVALID_TITLE_COLOR", "이름표 색상은 #RRGGBB 형식이어야 해요.");
        if (!effect.equals("NONE") && !effect.equals("SHINE"))
            throw new ApiProblem(400, "INVALID_TITLE_EFFECT", "칭호 효과는 없음 또는 반짝임이어야 해요.");
        reason = AdminReason.require(reason);
        requirePlayer(playerId);
        Map<String, Object> previous = db.sql("""
                SELECT title_text, color, color_target, effect FROM player_custom_titles WHERE player_id = ? FOR UPDATE
                """).param(playerId).query((rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("title", rs.getString(1));
                    m.put("color", rs.getString(2));
                    m.put("colorTarget", rs.getString(3));
                    m.put("effect", rs.getString(4));
                    return m;
                }).optional().orElse(Map.of());
        db.sql("""
                INSERT INTO player_custom_titles(player_id, title_text, color, color_target, effect, granted_by, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, now())
                ON CONFLICT (player_id) DO UPDATE SET title_text=EXCLUDED.title_text, color=EXCLUDED.color,
                    color_target=EXCLUDED.color_target,
                    effect=EXCLUDED.effect,
                    granted_by=EXCLUDED.granted_by, updated_at=EXCLUDED.updated_at
                """).params(playerId, title, color.toUpperCase(Locale.ROOT), colorTarget, effect, adminPlayerId).update();
        audit.record(new AdminAuditLog.Entry(adminPlayerId, "PLAYER_TITLE_SET", "PLAYER", playerId.toString(), reason,
                Map.of("title", title, "color", color.toUpperCase(Locale.ROOT), "colorTarget", colorTarget, "effect", effect,
                        "before", previous, "after", Map.of("title", title, "color", color.toUpperCase(Locale.ROOT),
                                "colorTarget", colorTarget, "effect", effect)), null, ip));
        island.ifAvailable(i -> i.titlesChanged("racing")); // 접속한 모두의 이름표가 다시 받게 (커밋 뒤)
        return Map.of("title", title, "color", color.toUpperCase(Locale.ROOT), "colorTarget", colorTarget, "effect", effect);
    }

    @Transactional
    public Map<String, Object> removeTitle(UUID adminPlayerId, UUID playerId, RemoveTitle input, String ip) {
        String reason = input == null || input.reason() == null ? "" : input.reason().strip();
        reason = AdminReason.require(reason);
        requirePlayer(playerId);
        boolean removed = db.sql("DELETE FROM player_custom_titles WHERE player_id = ?").param(playerId).update() == 1;
        audit.record(new AdminAuditLog.Entry(adminPlayerId, "PLAYER_TITLE_REMOVE", "PLAYER", playerId.toString(), reason,
                Map.of("removed", removed), null, ip));
        if (removed) island.ifAvailable(i -> i.titlesChanged("racing"));
        return Map.of("removed", removed);
    }

    private void requirePlayer(UUID playerId) {
        if (!db.sql("SELECT EXISTS(SELECT 1 FROM players WHERE id = ?)").param(playerId).query(Boolean.class).single())
            throw new ApiProblem(404, "NOT_FOUND", "플레이어를 찾을 수 없어요.");
    }

    /** 미니게임 기록 상위: 카트 코스별 · 오리배 최고 기록과 판 수, F1 최고 랩 5개 */
    private List<Map<String, Object>> records(UUID playerId) {
        List<Map<String, Object>> out = new ArrayList<>();
        out.addAll(db.sql("""
                SELECT * FROM (
                    SELECT 'kart' AS game, track_id AS course, MIN(finish_time) AS best, count(*) AS plays
                      FROM kart_room_results WHERE player_id = ? GROUP BY track_id
                    UNION ALL
                    SELECT 'duckboat', NULL, MIN(finish_time), count(*)
                      FROM duckboat_room_results WHERE player_id = ? HAVING count(*) > 0
                ) r ORDER BY plays DESC LIMIT 6
                """).params(playerId, playerId).query((rs, i) -> record(rs.getString("game"), rs.getString("course"),
                        rs.getBigDecimal("best"), rs.getLong("plays"))).list());
        out.addAll(db.sql("SELECT lap_key, lap_time FROM f1_best_laps WHERE player_id = ? ORDER BY lap_time LIMIT 5")
                .param(playerId).query((rs, i) -> record("f1", rs.getString("lap_key"), rs.getBigDecimal("lap_time"), null)).list());
        return out;
    }

    private static Map<String, Object> record(String game, String course, BigDecimal best, Long plays) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("game", game);
        m.put("course", course);
        m.put("bestSeconds", best == null ? null : best.doubleValue());
        m.put("plays", plays);
        return m;
    }

    /** 가린 로그인 id 펼치기. 보는 것도 감사 로그에 남긴다 (사유를 비우면 "CS 조회"). */
    @Transactional
    public Map<String, Object> revealIdentity(UUID adminPlayerId, UUID playerId, String reason, String ip) {
        List<Map<String, Object>> ids = db.sql("""
                SELECT ai.provider, ai.provider_subject FROM auth_identities ai
                  JOIN players p ON p.account_id = ai.account_id WHERE p.id = ? ORDER BY ai.created_at
                """).param(playerId).query((rs, i) -> Map.<String, Object>of(
                        "provider", rs.getString("provider"), "loginId", rs.getString("provider_subject"))).list();
        if (ids.isEmpty()) {
            throw new ApiProblem(404, "NOT_FOUND", "플레이어를 찾을 수 없어요.");
        }
        audit.record(new AdminAuditLog.Entry(adminPlayerId, "PII_REVEAL", "PLAYER", playerId.toString(),
                AdminReason.optional(reason, "CS 조회"), Map.of(), null, ip));
        return Map.of("identities", ids);
    }

    /** mail: 유저에게 폰 메일로 알릴지 (기본 true) */
    public record Adjust(Object amount, String reason, Boolean mail, String publicReason) {}

    /** 코인 지급(+) · 회수(-). 회수는 잔액까지만. */
    @Transactional
    public Result adjust(UUID adminPlayerId, UUID targetId, Adjust in, String key, String ip) {
        if (in == null || in.amount() == null) {
            throw new ApiProblem(400, "INVALID_REQUEST", "금액과 사유(500자 이내)를 넣어 주세요.");
        }
        AdminReason.require(in.reason());
        long amount = parseAmount(in.amount());
        if (amount == 0) {
            throw new ApiProblem(400, "INVALID_AMOUNT", "0이 아닌 금액을 입력해 주세요.");
        }
        boolean notify = !Boolean.FALSE.equals(in.mail());
        String publicReason = in.publicReason() == null ? null : in.publicReason().strip();
        if (publicReason != null && publicReason.length() > 100) {
            throw new ApiProblem(400, "INVALID_REQUEST", "유저에게 보여 줄 사유는 100자까지예요.");
        }
        // 요청 해시에 내용 전부: 같은 키로 다른 금액을 보내면 409
        String request = targetId + ":" + amount + ":" + in.reason().strip() + ":" + notify + ":" + publicReason;
        db.sql("SELECT id FROM players WHERE id = ? FOR UPDATE").param(adminPlayerId).query(UUID.class).single();
        return operations.execute(adminPlayerId, "ADMIN_COIN_ADJUST", key, request, 201, op -> {
            CoinMove move = applyCoin(adminPlayerId, targetId, amount, op);
            long before = move.before();
            long after = move.after();
            UUID tx = move.transactionId();
            audit.record(new AdminAuditLog.Entry(adminPlayerId, "COIN_ADJUST", "PLAYER", targetId.toString(),
                    in.reason().strip(), Map.of("amount", Long.toString(amount),
                            "balanceBefore", Long.toString(before), "balanceAfter", Long.toString(after),
                            "notify", notify), op, ip));
            if (notify) {
                String title = amount > 0 ? "운영팀이 냥을 보냈어요" : "운영팀이 냥을 회수했어요";
                String body = (amount > 0 ? "+" : "") + String.format("%,d", amount) + "냥"
                        + (publicReason == null || publicReason.isEmpty() ? "" : " · " + publicReason);
                mail.send(targetId, MailService.Kind.ADMIN_NOTICE, title, body,
                        Map.of("type", "COIN", "amount", Long.toString(amount),
                                "balance", Long.toString(after)), "admin-coin:" + op);
            }
            Map<String, Object> res = new LinkedHashMap<>();
            res.put("playerId", targetId);
            res.put("amount", Long.toString(amount));
            res.put("balanceBefore", Long.toString(before));
            res.put("balanceAfter", Long.toString(after));
            res.put("transactionId", tx);
            return res;
        });
    }

    /** 원장 한 줄로 움직인 결과 */
    record CoinMove(long before, long after, UUID transactionId) {}

    static long parseAmount(Object raw) {
        String value = String.valueOf(raw).strip();
        if (!value.matches("-?[0-9]+")) throw new ApiProblem(400, "INVALID_AMOUNT", "냥은 정수로 입력해 주세요.");
        try {
            long amount = Long.parseLong(value);
            return amount;
        } catch (NumberFormatException e) {
            throw new ApiProblem(400, "COIN_RANGE_EXCEEDED", "냥은 signed 64-bit 정수 범위여야 합니다.");
        }
    }

    /**
     * 관리자 코인 이동 한 번: 잔액 잠금 → signed 64-bit 범위 확인 → 원장 {@code ADMIN_ADJUSTMENT}.
     * 코인 조정과 우편 첨부가 같이 쓴다. {@link BusinessOperations#execute} 안(같은 트랜잭션)에서 부른다.
     */
    CoinMove applyCoin(UUID adminPlayerId, UUID targetId, long amount, UUID op) {
        Long before = db.sql("SELECT coin_balance FROM players WHERE id = ? FOR UPDATE").param(targetId)
                .query(Long.class).optional()
                .orElseThrow(() -> new ApiProblem(404, "NOT_FOUND", "플레이어를 찾을 수 없어요."));
        final long after;
        try {
            after = Math.addExact(before, amount);
        } catch (ArithmeticException e) {
            throw new ApiProblem(409, "COIN_RANGE_EXCEEDED", "조정 후 냥이 signed 64-bit 범위를 벗어납니다.",
                    Map.of("balance", Long.toString(before), "amount", Long.toString(amount)));
        }
        if (after < 0) {
            throw new ApiProblem(409, "INSUFFICIENT_COIN", "잔액보다 많이 회수할 수 없어요.",
                    Map.of("balance", Long.toString(before)));
        }
        db.sql("UPDATE players SET coin_balance = ?, row_version = row_version + 1, updated_at = now() WHERE id = ?")
                .params(after, targetId).update();
        UUID tx = UUID.randomUUID();
        db.sql("""
                INSERT INTO coin_transactions (id, player_id, amount, balance_after, reason_type, business_operation_id, leg_type)
                VALUES (?, ?, ?, ?, ?, ?, 'PRIMARY')
                """).params(tx, targetId, amount, after, CoinReasonType.ADMIN_ADJUSTMENT.name(), op).update();
        return new CoinMove(before, after, tx);
    }

    /** 감사 로그 거르기 (모두 선택). from · to 는 한국 날짜, to 는 그 날 끝까지 */
    public record AuditFilter(String targetType, String targetId, UUID adminId, String admin, String target,
                              String action, java.time.LocalDate from, java.time.LocalDate to, int limit, int offset) {
        public AuditFilter(String targetType, String targetId, UUID adminId, String admin, String target,
                           String action, java.time.LocalDate from, java.time.LocalDate to, int limit) {
            this(targetType, targetId, adminId, admin, target, action, from, to, limit, 0);
        }
    }

    /** 감사 로그 (최신순, 관리자 · 대상 · 기간 · 종류로 거르기) */
    @Transactional(readOnly = true)
    public List<Map<String, Object>> auditLog(String targetType, String targetId, UUID admin, int limit) {
        return auditLog(new AuditFilter(targetType, targetId, admin, null, null, null, null, null, limit));
    }

    @Transactional(readOnly = true)
    public List<Map<String, Object>> auditLog(AuditFilter f) {
        java.time.ZoneId seoul = java.time.ZoneId.of("Asia/Seoul");
        Timestamp from = f.from() == null ? null : Timestamp.from(f.from().atStartOfDay(seoul).toInstant());
        Timestamp to = f.to() == null ? null : Timestamp.from(f.to().plusDays(1).atStartOfDay(seoul).toInstant());
        String adminLike = likeOrNull(f.admin());
        String target = blankToNull(f.target());
        String targetLike = likeOrNull(target);
        String action = blankToNull(f.action());
        return db.sql("""
                SELECT x.id, x.action, x.target_type, x.target_id, x.reason, x.payload::text AS payload, x.created_at, x.request_id,
                       x.admin_player_id, p.nickname AS admin_nickname,
                       (SELECT t.nickname FROM players t WHERE x.target_type = 'PLAYER' AND t.id::text = x.target_id) AS target_nickname
                  FROM admin_actions x JOIN players p ON p.id = x.admin_player_id
                 WHERE (CAST(? AS varchar) IS NULL OR x.target_type = ?)
                   AND (CAST(? AS varchar) IS NULL OR x.target_id = ?)
                   AND (CAST(? AS uuid) IS NULL OR x.admin_player_id = ?)
                   AND (CAST(? AS varchar) IS NULL OR p.nickname ILIKE ?)
                   AND (CAST(? AS varchar) IS NULL OR x.target_id = ?
                        OR (x.target_type = 'PLAYER' AND x.target_id IN (SELECT t.id::text FROM players t WHERE t.nickname ILIKE ?)))
                   AND (CAST(? AS varchar) IS NULL OR x.action = ?)
                   AND (CAST(? AS timestamptz) IS NULL OR x.created_at >= ?)
                   AND (CAST(? AS timestamptz) IS NULL OR x.created_at < ?)
                 ORDER BY x.created_at DESC, x.id LIMIT ? OFFSET ?
                """).params(f.targetType(), f.targetType(), f.targetId(), f.targetId(), f.adminId(), f.adminId(),
                        adminLike, adminLike, target, target, targetLike, action, action, from, from, to, to,
                        Math.max(1, Math.min(f.limit(), 501)), Math.max(0, Math.min(f.offset(), 100_000)))
                .query((rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", rs.getObject("id", UUID.class));
                    m.put("action", rs.getString("action"));
                    m.put("targetType", rs.getString("target_type"));
                    m.put("targetId", rs.getString("target_id"));
                    m.put("targetNickname", rs.getString("target_nickname"));
                    m.put("reason", rs.getString("reason"));
                    m.put("payload", json.readTree(rs.getString("payload")));
                    m.put("adminPlayerId", rs.getObject("admin_player_id", UUID.class));
                    m.put("adminNickname", rs.getString("admin_nickname"));
                    m.put("createdAt", rs.getTimestamp("created_at").toInstant().toString());
                    m.put("requestId", rs.getString("request_id"));
                    return m;
                }).list();
    }

    /** 감사 로그에 나온 행동 종류 (거르기 목록) */
    @Transactional(readOnly = true)
    public List<String> auditActions() {
        return db.sql("SELECT DISTINCT action FROM admin_actions ORDER BY action").query(String.class).list();
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s.strip();
    }

    /** 부분 일치용 ILIKE 글자 (% _ 역슬래시는 글자로). 비면 null */
    static String likeOrNull(String s) {
        String v = blankToNull(s);
        return v == null ? null : "%" + v.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
    }

    private static String mask(String loginId) {
        if (loginId == null) {
            return null;
        }
        return loginId.length() <= 2 ? "**" : loginId.substring(0, 2) + "*".repeat(Math.min(loginId.length() - 2, 8));
    }

    private static UUID uuidOrNull(String s) {
        try {
            return s.length() == 36 ? UUID.fromString(s) : null;
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    /**
     * 지금 섬에 접속한 사람 (섬 메모리 기준 · 손님 포함). 섬이 없으면 빈 목록.
     * 같은 회원의 여러 연결은 한 명으로 묶고, 실제 사용자 · AI 에이전트 · 손님으로 나눈다 ({@link OnlineRoster}).
     */
    public Map<String, Object> online() {
        Island live = island.getIfAvailable();
        List<Map<String, Object>> list = live == null ? List.of() : live.liveList();
        Set<UUID> memberIds = new HashSet<>();
        for (Map<String, Object> r : list) {
            if (r.get("playerId") instanceof UUID id) memberIds.add(id);
        }
        Set<UUID> agentIds = agents.agentIdsAmong(memberIds);
        return OnlineRoster.summarize(list, agentIds, agentActivity(agentIds), live == null ? 0 : live.maxPlayers());
    }

    /** 에이전트가 3분 안에 보낸 마지막 상태의 하는 일 (실행기 1분 주기 보고). 없으면 빠진다 */
    private Map<UUID, String> agentActivity(Set<UUID> agentIds) {
        if (agentIds.isEmpty()) return Map.of();
        Map<UUID, String> out = new HashMap<>();
        db.sql("""
                SELECT DISTINCT ON (player_id) player_id, activity FROM agent_heartbeats
                WHERE player_id IN (:ids) AND at > now() - interval '3 minutes'
                ORDER BY player_id, at DESC
                """).param("ids", List.copyOf(agentIds))
                .query((rs, i) -> Map.entry(rs.getObject("player_id", UUID.class), rs.getString("activity")))
                .list().forEach(e -> out.put(e.getKey(), e.getValue()));
        return out;
    }
}
