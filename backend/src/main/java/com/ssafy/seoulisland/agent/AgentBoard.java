package com.ssafy.seoulisland.agent;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import com.ssafy.seoulisland.mvp.ApiProblem;

import tools.jackson.databind.json.JsonMapper;

/**
 * 관리자 운영 화면 (로드맵 11단계, docs/designs/agent-admin-console.md).
 *
 * <ul>
 *   <li>표 한 줄: 이름 · 상태 · 위치 · 지금 행동 · 장기 목표 · 다음 목표 · 막힌 이유 · 최근 활동 · 자산 · 경고</li>
 *   <li>행동 누락 감시: 24시간 활동 없음 · 목표 정체 · 반복 실패 · 한 콘텐츠만 · 관리자 강제 지시 중 · 옷 안 바꿈 · 살 수 있는데 안 삼 ·
 *       생활 성향인데 농사 안 함 · 한 게임만 · 목표 막힘 · 선택했지만 실행 실패 · 했지만 안 보임. 경고마다 원인 · 추천 조치 · 한 번 실행</li>
 *   <li>상세: 목표 → 다음 단계 → 현재 행동 → 막힌 이유, 24시간 타임라인, 7일 활동 분포, 자산, 기억 · 관계 · 관리자 개입</li>
 *   <li>콘텐츠 참여: 24시간 · 7일 동안 한 콘텐츠와 한 번도 안 한 콘텐츠</li>
 * </ul>
 * 내부 활동 코드는 화면에 그대로 보이지 않게 한국어 이름을 같이 준다.
 */
@Service
public class AgentBoard {

    /** 화면에 보이는 활동 이름 (내부 코드를 노출하지 않음) */
    static final Map<String, String> LABEL = Map.ofEntries(
            Map.entry("fishing", "낚시"), Map.entry("farming", "농사"), Map.entry("minigame", "미니게임"), Map.entry("explore", "구경"),
            Map.entry("sell", "물고기 팔기"), Map.entry("story", "퀘스트"), Map.entry("story_obj", "메인스토리"), Map.entry("together", "같이 놀기"),
            Map.entry("place", "장소 이동"), Map.entry("chat", "대화"), Map.entry("home", "집에 가기"), Map.entry("casino", "카지노"),
            Map.entry("buy_style", "옷 사기"), Map.entry("buy_car", "차 사기"), Map.entry("buy_home", "집 사기"), Map.entry("mortgage_home", "대출로 집"),
            Map.entry("repay_loan", "대출 상환"), Map.entry("decorate_home", "집 꾸미기"), Map.entry("quest_claim", "퀘스트 보상"),
            Map.entry("unstick", "멈춤 풀기"), Map.entry("idle", "쉬는 중"), Map.entry("battle", "배틀로얄 상주"));
    /** 참여를 보는 주요 콘텐츠 (7일 동안 70% 이상 경험이 운영 목표) */
    static final List<String> MAIN_CONTENT = List.of("fishing", "farming", "minigame", "explore", "together", "buy_style", "story_obj", "casino");
    static final Set<String> VISIBLE = Set.of("fishing", "farming", "minigame", "buy_style", "casino");
    static final Duration ONLINE = Duration.ofMinutes(3);

    private final JdbcClient db;
    private final AgentAccounts accounts;
    private final AgentEvaluation evaluation;
    private final AgentGoals goals;
    private final AgentStoryPlan story;
    private final AgentMemory memory;
    private final AgentSociety society;
    private final JsonMapper json;
    private Clock clock = Clock.systemUTC();

    public AgentBoard(JdbcClient db, AgentAccounts accounts, AgentEvaluation evaluation, AgentGoals goals, AgentStoryPlan story,
            AgentMemory memory, AgentSociety society, JsonMapper json) {
        this.db = db;
        this.accounts = accounts;
        this.evaluation = evaluation;
        this.goals = goals;
        this.story = story;
        this.memory = memory;
        this.society = society;
        this.json = json;
    }

    void clock(Clock clock) {
        this.clock = clock;
    }

    static String label(String activity) {
        return activity == null ? "-" : LABEL.getOrDefault(activity, activity.startsWith("place:") ? "장소 이동" : "기타");
    }

    // ---------- 표 ----------

    public Map<String, Object> board() {
        Instant now = clock.instant();
        List<Map<String, Object>> rows = new ArrayList<>();
        for (Map<String, Object> a : accounts.players()) rows.add(row((UUID) a.get("playerId"), (String) a.get("nickname"), now));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("at", now);
        out.put("agents", rows);
        out.put("labels", LABEL);
        out.put("identity", identityMix());
        return out;
    }

    /** 14단계: 서 있는 이유 (하트비트 waiting) — 목적 없이 멈춘 것과 기다리는 것을 구분해 보여 준다 */
    static final Map<String, String> WAITING = Map.of("npc", "NPC 기다림", "friend", "친구 기다림", "game_entry", "게임 입장 대기",
            "spot", "빈자리 기다림", "sightseeing", "구경하는 중", "plan", "약속 시간 기다림");

    static String waitingLabel(String waiting) {
        if (waiting == null || "null".equals(waiting)) return null;
        return WAITING.getOrDefault(waiting.replaceAll(":.*", ""), "기다림");
    }

    /** 15단계: 언어권 · 닉네임 유형 · 접속 시간대 · 한국어 수준 분포 (옛 카드는 한국어권 기본) */
    Map<String, Object> identityMix() {
        Map<String, Object> out = new LinkedHashMap<>();
        for (String[] f : new String[][] { { "locales", "locale", "ko-KR" }, { "nicknameStyles", "nicknameStyle", "-" }, { "timezones", "timezone", "Asia/Seoul" },
                { "koreanLevels", "koreanLevel", "fluent" } }) {
            Map<String, Long> m = new java.util.TreeMap<>();
            db.sql("SELECT coalesce(card->>'" + f[1] + "', ?) AS v, count(*) FROM agent_cards WHERE enabled GROUP BY v").param(f[2])
                    .query((rs, i) -> m.put(rs.getString(1), rs.getLong(2))).list();
            out.put(f[0], m);
        }
        return out;
    }

    Map<String, Object> row(UUID id, String nickname, Instant now) {
        Map<String, Object> r = new LinkedHashMap<>();
        r.put("playerId", id);
        r.put("nickname", nickname);
        Map<String, Object> beat = db.sql("""
                SELECT at, activity, state, place, waiting, travel_mode, travel_phase, dest_place, stuck_reason, stuck_seconds
                FROM agent_heartbeats WHERE player_id=? ORDER BY at DESC LIMIT 1
                """).param(id).query((rs, i) -> {
                    Map<String, Object> m = new java.util.HashMap<>();
                    m.put("at", rs.getTimestamp(1).toInstant());
                    m.put("activity", rs.getString(2));
                    m.put("state", rs.getString(3));
                    m.put("place", String.valueOf(rs.getString(4)));
                    m.put("waiting", String.valueOf(rs.getString(5)));
                    m.put("mode", rs.getString(6));
                    m.put("phase", rs.getString(7));
                    m.put("dest", rs.getString(8));
                    m.put("stuck", rs.getString(9));
                    m.put("stuckSeconds", rs.getInt(10));
                    return m;
                }).optional().orElse(null);
        Map<String, Object> control = db.sql("SELECT forced_activity, settings::text FROM agent_runtime_controls WHERE player_id=?").param(id)
                .query((rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("forced", rs.getString(1));
                    m.put("settings", json.readTree(rs.getString(2)));
                    return m;
                }).optional().orElse(Map.of());
        boolean disabled = control.get("settings") != null && String.valueOf(control.get("settings")).contains("\"enabled\":false");
        boolean online = beat != null && Duration.between((Instant) beat.get("at"), now).compareTo(ONLINE) <= 0;
        r.put("status", disabled ? "꺼짐" : online ? ("away".equals(beat.get("state")) ? "자리 비움" : "접속 중") : "접속 안 함");
        r.put("place", beat == null ? "-" : beat.get("place"));
        r.put("doing", beat == null ? "-" : label((String) beat.get("activity")));
        r.put("waiting", beat == null ? null : waitingLabel((String) beat.get("waiting")));
        r.put("lastSeenAt", beat == null ? null : beat.get("at"));
        // 이동 관측 (작업지시 1번): 접속 중일 때만 — 끊긴 에이전트의 옛 이동 · 막힘은 지금 상태가 아니다
        boolean live = online && !"away".equals(beat.get("state"));
        r.put("travel", live ? AgentMovement.modeLabel((String) beat.get("mode"), (String) beat.get("phase")) : null);
        r.put("destination", live ? beat.get("dest") : null);
        long stuckFor = !live || beat.get("stuck") == null ? 0
                : (Integer) beat.get("stuckSeconds") + Math.max(0, Duration.between((Instant) beat.get("at"), now).getSeconds());
        r.put("stuck", stuckFor > 0 || (live && beat.get("stuck") != null)
                ? Map.of("reason", AgentMovement.stuckLabel((String) beat.get("stuck")), "seconds", stuckFor) : null);
        Map<String, Object> g = safe(() -> goals.adminGoals(id));
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> tree = g == null ? List.of() : (List<Map<String, Object>>) g.getOrDefault("goals", List.of());
        List<Map<String, Object>> active = tree.stream().filter(x -> Set.of("ACTIVE", "BLOCKED").contains(x.get("status"))).toList();
        r.put("longGoal", active.stream().filter(x -> "long".equals(x.get("level"))).map(x -> x.get("title")).findFirst().orElse(null));
        r.put("nextGoal", active.stream().filter(x -> !"long".equals(x.get("level"))).map(x -> x.get("title")).findFirst().orElse(null));
        Map<String, Object> current = active.stream().filter(x -> !"long".equals(x.get("level"))).findFirst()
                .orElse(active.stream().findFirst().orElse(null));
        r.put("goalProgress", current == null ? null : current.get("progress"));
        r.put("goalSummary", current == null ? null : goalSummary(String.valueOf(current.get("title")), current.get("progress")));
        r.put("blocked", active.stream().filter(x -> "BLOCKED".equals(x.get("status")))
                .map(x -> x.get("title") + " (" + String.valueOf(x.get("blocker")).replaceAll(".*code=([A-Z_]+).*", "$1") + ")").findFirst().orElse(null));
        r.put("assets", assets(id));
        r.put("type", typeOf(cardJson(id)));
        r.put("lastFailure", db.sql("""
                SELECT selected_at, activity, failure_code FROM agent_action_runs WHERE player_id=? AND status='FAILED' AND selected_at >= ?
                ORDER BY selected_at DESC LIMIT 1
                """).params(id, Timestamp.from(now.minus(Duration.ofHours(24)))).query((rs, i) -> Map.<String, Object>of("at", rs.getTimestamp(1).toInstant(),
                "activity", label(rs.getString(2)), "failure", String.valueOf(rs.getString(3)))).optional().orElse(null));
        r.put("lastActivityAt", db.sql("SELECT max(selected_at) FROM agent_action_runs WHERE player_id=?").param(id).query(Timestamp.class)
                .optional().map(Timestamp::toInstant).orElse(null));
        r.put("coverage", coverage(id, now));
        r.put("forced", control.get("forced") != null);
        List<Map<String, Object>> warns = new ArrayList<>(warnings(id, now, control, active));
        if (stuckFor >= AgentMovement.STUCK_WARN_SECONDS)
            warns.add(0, new Warn("STUCK_NOW", "이동 막힘", AgentMovement.stuckLabel((String) beat.get("stuck")) + " · " + stuckFor + "초째 · 목적지 "
                    + (beat.get("dest") == null ? "-" : beat.get("dest")), "주변 혼잡 · 길 지도(walkgrid) 확인 · 다른 곳으로 한 번 보내기", "explore").view());
        r.put("warnings", warns);
        return r;
    }

    /** 표 한 칸: "집 구매 38%" (진행률이 없으면 제목만, 너무 길면 자른다) */
    static String goalSummary(String title, Object progress) {
        String t = title == null || "null".equals(title) ? "" : title.strip();
        if (t.length() > 14) t = t.substring(0, 13) + "…";
        if (!(progress instanceof Number n)) return t;
        return t + " " + Math.round(Math.max(0, Math.min(1, n.doubleValue())) * 100) + "%";
    }

    private static <T> T safe(java.util.function.Supplier<T> s) {
        try {
            return s.get();
        } catch (RuntimeException e) {
            return null;
        }
    }

    Map<String, Object> assets(UUID id) {
        Map<String, Object> a = new LinkedHashMap<>();
        a.put("coins", db.sql("SELECT coin_balance FROM players WHERE id=?").param(id).query(Long.class).optional().orElse(0L));
        a.put("debt", db.sql("SELECT coalesce(sum(principal_left+interest_left),0) FROM loans WHERE player_id=? AND status='ACTIVE'").param(id)
                .query(Long.class).single());
        a.put("homes", db.sql("SELECT count(*) FROM owned_assets WHERE owner_player_id=? AND asset_type='PROPERTY' AND lifecycle_status='ACTIVE'")
                .param(id).query(Long.class).single());
        a.put("vehicles", db.sql("SELECT count(*) FROM player_vehicle_models WHERE player_id=?").param(id).query(Long.class).single());
        a.put("outfits", db.sql("SELECT coalesce(sum(quantity),0) FROM customization_stock WHERE player_id=?").param(id).query(Long.class).single());
        a.put("furniture", db.sql("""
                SELECT coalesce((SELECT CASE WHEN jsonb_typeof(house)='array' THEN jsonb_array_length(house) ELSE 0 END FROM player_customization WHERE player_id=?),0)
                """).param(id).query(Long.class).single());
        a.put("fish", db.sql("SELECT count(*) FROM sea_fish_catches WHERE player_id=? AND status='OWNED'").param(id).query(Long.class).single());
        return a;
    }

    /** 24시간 · 7일 동안 해 본 콘텐츠와 한 번도 안 한 주요 콘텐츠 */
    Map<String, Object> coverage(UUID id, Instant now) {
        List<String> day = done(id, now.minus(Duration.ofHours(24)));
        List<String> week = done(id, now.minus(Duration.ofDays(7)));
        Map<String, Object> c = new LinkedHashMap<>();
        c.put("day", day.stream().map(AgentBoard::label).toList());
        c.put("week", week.stream().map(AgentBoard::label).toList());
        long main = MAIN_CONTENT.stream().filter(week::contains).count();
        c.put("weekShare", AgentEvaluation.round((double) main / MAIN_CONTENT.size()));
        c.put("never", MAIN_CONTENT.stream().filter(x -> !week.contains(x)).map(AgentBoard::label).toList());
        return c;
    }

    private List<String> done(UUID id, Instant since) {
        return db.sql("SELECT DISTINCT activity FROM agent_action_runs WHERE player_id=? AND status='DONE' AND selected_at>=? ORDER BY 1")
                .params(id, Timestamp.from(since)).query(String.class).list();
    }

    /**
     * 목록 '유형' 칸 (작업지시 6번 목록 순서): 생활형 · 게임형 (성향 생활 ↔ 미니게임 중 높은 쪽) + 외국어권이면 언어권.
     * 카드가 없거나 성향이 없으면 "-"
     */
    String typeOf(String cardJson) {
        if (cardJson == null) return "-";
        try {
            var card = json.readTree(cardJson);
            var stats = card.path("stats");
            String kind = !stats.has("life") || !stats.has("minigame") ? "-" : stats.get("life").asInt() >= stats.get("minigame").asInt() ? "생활형" : "게임형";
            String locale = card.path("locale").asString("ko-KR");
            return "ko-KR".equals(locale) ? kind : kind + " · " + locale.substring(0, 2);
        } catch (RuntimeException e) {
            return "-";
        }
    }

    // ---------- 행동 누락 감시 ----------

    record Warn(String code, String label, String cause, String recommend, String run) {
        Map<String, Object> view() {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("code", code);
            m.put("label", label);
            m.put("cause", cause);
            m.put("recommend", recommend);
            m.put("run", run);
            return m;
        }
    }

    @SuppressWarnings("unchecked")
    List<Map<String, Object>> warnings(UUID id, Instant now, Map<String, Object> control, List<Map<String, Object>> activeGoals) {
        List<Warn> w = new ArrayList<>();
        Timestamp day = Timestamp.from(now.minus(Duration.ofHours(24)));
        Timestamp week = Timestamp.from(now.minus(Duration.ofDays(7)));
        long actions24 = db.sql("SELECT count(*) FROM agent_action_runs WHERE player_id=? AND selected_at>=?").params(id, day).query(Long.class).single();
        if (actions24 == 0) w.add(new Warn("NO_ACTIVITY_24H", "24시간 활동 없음", "최근 24시간 행동 기록이 없음 (실행기 꺼짐 · 접속 실패 · 관리자 끔)",
                "실행기 로그와 켜기 상태 확인", null));
        Map<String, Long> byActivity = new LinkedHashMap<>();
        db.sql("SELECT activity, count(*) FROM agent_action_runs WHERE player_id=? AND selected_at>=? GROUP BY activity").params(id, day)
                .query((rs, i) -> byActivity.put(rs.getString(1), rs.getLong(2))).list();
        byActivity.entrySet().stream().filter(e -> actions24 >= 5 && e.getValue() >= actions24 * 0.8).findFirst().ifPresent(e ->
                w.add(new Warn("ONE_CONTENT_ONLY", "한 콘텐츠만 반복", label(e.getKey()) + " 이 24시간 행동의 80% 이상",
                        "반복 패널티가 걸리는지 확인 · 다른 콘텐츠 한 번 실행", e.getKey().equals("fishing") ? "farming" : "fishing")));
        Map<String, Object> eval = safe(() -> evaluation.evaluateOne(id, now.minus(Duration.ofHours(24))));
        if (eval != null && eval.get("loops") instanceof List<?> loops && !loops.isEmpty()) {
            Map<String, Object> l = (Map<String, Object>) loops.get(0);
            w.add(new Warn("REPEATED_FAILURE", "반복 실패", label((String) l.get("activity")) + " 이 " + l.get("failure") + " 로 " + l.get("times") + "번 연달아 실패",
                    "실패 원인(이동 · 서버 · 잠김)을 고친 뒤 원인 다시 계산", null));
        }
        if (control.get("forced") != null) w.add(new Warn("ADMIN_FORCED", "관리자 강제 지시 중", "지시: " + label((String) control.get("forced")),
                "필요 없으면 강제 지시 해제", null));
        activeGoals.stream().filter(g -> "BLOCKED".equals(g.get("status"))).findFirst().ifPresent(g ->
                w.add(new Warn("GOAL_BLOCKED", "목표 막힘", g.get("title") + " — " + String.valueOf(g.get("blocker")), "돈 · 장소 · 아이템 · 선행 조건 확인", null)));
        Instant styled = db.sql("SELECT updated_at FROM player_customization WHERE player_id=?").param(id).query(Timestamp.class).optional()
                .map(Timestamp::toInstant).orElse(null);
        if (styled == null || styled.isBefore(now.minus(Duration.ofDays(7))))
            w.add(new Warn("OUTFIT_STALE", "오래 옷을 안 바꿈", "7일 넘게 옷 · 집 꾸미기 변화 없음", "옷 사기를 한 번 실행", "buy_style"));
        long farming7 = db.sql("SELECT count(*) FROM agent_action_runs WHERE player_id=? AND activity='farming' AND selected_at>=?").params(id, week)
                .query(Long.class).single();
        Integer life = cardStat(id, "life");
        if (life != null && life >= 60 && farming7 == 0)
            w.add(new Warn("LIFE_NO_FARMING", "생활 성향인데 농사 안 함", "생활 성향 " + life + " · 7일 농사 0번", "농사를 한 번 실행", "farming"));
        List<String> games = db.sql("SELECT DISTINCT game_id FROM minigame_runs WHERE player_id=? AND started_at>=? AND status='ACCEPTED'")
                .params(id, week).query(String.class).list();
        long gamePlays = db.sql("SELECT count(*) FROM minigame_runs WHERE player_id=? AND started_at>=? AND status='ACCEPTED'").params(id, week)
                .query(Long.class).single();
        if (gamePlays >= 4 && games.size() == 1)
            w.add(new Warn("SINGLE_GAME", "한 게임만 함", "7일 동안 " + games.get(0) + " 만 " + gamePlays + "판", "다른 미니게임을 한 번 실행", "minigame"));
        boolean wantsHome = cardText(id, "wish").matches(".*((?<!맛)집|아파트).*");
        if (wantsHome) {
            long coins = db.sql("SELECT coin_balance FROM players WHERE id=?").param(id).query(Long.class).optional().orElse(0L);
            Long cheapest = db.sql("SELECT min(base_price) FROM property_parcels WHERE sale_status='AVAILABLE'").query(Long.class).optional().orElse(null);
            long homes = db.sql("SELECT count(*) FROM owned_assets WHERE owner_player_id=? AND asset_type='PROPERTY' AND lifecycle_status='ACTIVE'")
                    .param(id).query(Long.class).single();
            boolean bought = db.sql("SELECT EXISTS(SELECT 1 FROM coin_transactions WHERE player_id=? AND reason_type='PROPERTY_BUY' AND created_at>=?)")
                    .params(id, Timestamp.from(now.minus(Duration.ofDays(3)))).query(Boolean.class).single();
            if (cheapest != null && homes == 0 && !bought && coins >= cheapest)
                w.add(new Warn("CAN_BUY_NOT_BUYING", "살 수 있는데 집을 안 삼", "지갑 " + coins + "냥 ≥ 가장 싼 집 " + cheapest + "냥",
                        "목표 관리자 저축 목표 · 큰 결정 루프 확인", null));
        }
        long selectedOnly = db.sql("""
                SELECT count(*) FROM agent_action_runs WHERE player_id=? AND status='SELECTED' AND selected_at < ? AND selected_at >= ?
                """).params(id, Timestamp.from(now.minus(Duration.ofMinutes(10))), day).query(Long.class).single();
        if (selectedOnly > 0)
            w.add(new Warn("SELECTED_NOT_STARTED", "선택했지만 실행 실패", selectedOnly + "개 행동이 고른 채 시작하지 못함", "실행기 로그 · 자원 잠금 확인", null));
        long invisible = db.sql("""
                SELECT count(*) FROM agent_action_runs r WHERE r.player_id=? AND r.status='DONE' AND r.selected_at>=? AND r.activity = ANY(?)
                  AND NOT EXISTS (SELECT 1 FROM agent_events e WHERE e.player_id=r.player_id AND e.correlation_id=r.action_key AND e.type='visibility.shown')
                """).params(id, day, VISIBLE.toArray(String[]::new)).query(Long.class).single();
        if (invisible > 0)
            w.add(new Warn("DONE_BUT_INVISIBLE", "실제로 했지만 보이지 않음", invisible + "개 행동이 다른 유저 화면에 보였다는 기록이 없음",
                    "실행기 섬 연결 · 자세/장소 전송 확인", null));
        Map<String, Object> exec = safe(() -> story.execution(id));
        if (exec != null && exec.get("lastEvidenceAt") instanceof Instant ev && ev.isBefore(now.minus(Duration.ofHours(24))))
            w.add(new Warn("GOAL_STALLED", "목표 정체", "메인스토리 증거가 24시간 넘게 늘지 않음", "스토리 화면에서 막힌 단계 확인 · 한 번 재시도", null));
        return w.stream().map(Warn::view).toList();
    }

    private Integer cardStat(UUID id, String key) {
        String raw = cardJson(id);
        if (raw == null) return null;
        try {
            var node = json.readTree(raw);
            var stats = node.path("stats");
            return stats.has(key) ? stats.get(key).asInt() : null;
        } catch (RuntimeException e) {
            return null;
        }
    }

    private String cardText(UUID id, String key) {
        String raw = cardJson(id);
        if (raw == null) return "";
        try {
            return json.readTree(raw).path(key).asString("");
        } catch (RuntimeException e) {
            return "";
        }
    }

    private String cardJson(UUID id) {
        return db.sql("""
                SELECT c.card::text FROM agent_cards c JOIN auth_identities ai ON ai.provider_subject=c.login_id AND ai.provider='LOCAL'
                JOIN players p ON p.account_id=ai.account_id WHERE p.id=? LIMIT 1
                """).param(id).query(String.class).optional().orElse(null);
    }

    // ---------- 상세 ----------

    public Map<String, Object> detail(UUID id) {
        if (!accounts.isAgent(id)) throw new ApiProblem(404, "NOT_FOUND", "에이전트가 아닙니다.");
        Instant now = clock.instant();
        String nickname = db.sql("SELECT nickname FROM players WHERE id=?").param(id).query(String.class).optional().orElse("?");
        Map<String, Object> out = new LinkedHashMap<>(row(id, nickname, now));
        out.put("card", cardJson(id) == null ? null : json.readTree(cardJson(id)));
        out.put("goals", safe(() -> goals.adminGoals(id)));
        out.put("story", safe(() -> story.adminView(id)));
        out.put("timeline", db.sql("""
                SELECT selected_at, activity, source, status, failure_code, detail FROM agent_action_runs
                WHERE player_id=? AND selected_at>=? ORDER BY selected_at DESC LIMIT 80
                """).params(id, Timestamp.from(now.minus(Duration.ofHours(24)))).query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("at", rs.getTimestamp(1).toInstant());
            m.put("activity", label(rs.getString(2)));
            m.put("source", rs.getString(3));
            m.put("status", rs.getString(4));
            m.put("failure", rs.getString(5));
            m.put("detail", rs.getString(6));
            return m;
        }).list());
        out.put("week", db.sql("""
                SELECT activity, count(*) FILTER (WHERE status='DONE') AS done, count(*) FILTER (WHERE status='FAILED') AS failed
                FROM agent_action_runs WHERE player_id=? AND selected_at>=? GROUP BY activity ORDER BY done DESC
                """).params(id, Timestamp.from(now.minus(Duration.ofDays(7)))).query((rs, i) -> Map.<String, Object>of(
                "activity", label(rs.getString(1)), "done", rs.getLong(2), "failed", rs.getLong(3))).list());
        out.put("memories", safe(() -> memory.list(id, 20).get("memories")));
        out.put("relations", safe(() -> society.relations(id).get("relations")));
        out.put("socialPlans", db.sql("""
                SELECT p.id,p.activity,p.place,p.scheduled_at,p.status,m.response,c.nickname
                FROM agent_social_plans p JOIN agent_social_plan_members m ON m.plan_id=p.id
                JOIN players c ON c.id=p.creator_player_id
                WHERE m.player_id=? ORDER BY p.created_at DESC LIMIT 20
                """).param(id).query((rs, i) -> {
            Map<String, Object> plan = new LinkedHashMap<>();
            plan.put("id", rs.getObject(1, UUID.class));
            plan.put("activity", rs.getString(2));
            plan.put("place", rs.getString(3));
            plan.put("scheduledAt", rs.getTimestamp(4) == null ? null : rs.getTimestamp(4).toInstant());
            plan.put("status", rs.getString(5));
            plan.put("response", rs.getString(6));
            plan.put("creatorName", rs.getString(7));
            return plan;
        }).list());
        out.put("interventions", db.sql("""
                SELECT action, reason, created_at FROM admin_actions WHERE target_id=? ORDER BY created_at DESC LIMIT 20
                """).param(id.toString()).query((rs, i) -> Map.<String, Object>of("action", rs.getString(1), "reason", rs.getString(2),
                "at", rs.getTimestamp(3).toInstant())).list());
        return out;
    }
}
