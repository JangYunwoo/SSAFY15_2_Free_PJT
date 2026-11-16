package com.ssafy.seoulisland.agent;

import java.sql.Date;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import tools.jackson.databind.json.JsonMapper;

/**
 * 에이전트 게임 실력 (작업지시 3번 "에이전트 게임 실력 성장").
 *
 * <ul>
 *   <li>게임마다 따로 (battle · racing): 한 게임 실력이 다른 게임에 그대로 옮겨 가지 않는다</li>
 *   <li>난이도 구간: 에이전트마다 초급(상한 0.35) · 중급(0.7) · 고급(0.9) — 사람을 늘 압도하지 않게 상한이 있다.
 *       방 안에 섞이도록 구간은 에이전트 id 로 고정 배분 (초급 40% · 중급 40% · 고급 20%)</li>
 *   <li>성장은 판 수가 아니라 실제 지표: 배틀 = 순위 · 생존 시간 비율 · 준 피해 · 교전 여부. 기대 성적보다 잘하면 오르고 못하면 조금 내린다</li>
 *   <li>막는 것: 교전 없이 금방 끝난 판(잠수 · 고의 패배 의심)은 반영하지 않음 · 하루에 오를 수 있는 양 상한 · 판당 변화 상한</li>
 *   <li>실력은 행동 능력으로 바뀐다 (승률을 직접 건드리지 않음): 반응 시간 · 조준 오차 · 사격 리듬 → FPS 워커의 봇 두뇌가 그 값으로 움직인다</li>
 * </ul>
 * DB 에 남으므로 재접속 · 서버 재시작 뒤에도 그대로다.
 */
@Service
public class AgentGameSkill {

    static final Map<String, Double> CAPS = Map.of("beginner", 0.35, "intermediate", 0.70, "advanced", 0.90);
    static final double DAY_GAIN_MAX = 0.06;
    static final double STEP_MAX = 0.03;
    static final ZoneId KST = ZoneId.of("Asia/Seoul");

    private final JdbcClient db;
    private final JsonMapper json;
    private Clock clock = Clock.systemUTC();

    public AgentGameSkill(JdbcClient db, JsonMapper json) {
        this.db = db;
        this.json = json;
    }

    void clock(Clock clock) {
        this.clock = clock;
    }

    /** 에이전트 id 로 고정한 난이도 구간 (방마다 초급 · 중급 · 고급이 섞이게) */
    static String tierOf(UUID player) {
        int bucket = Math.floorMod(player.hashCode(), 10);
        return bucket < 4 ? "beginner" : bucket < 8 ? "intermediate" : "advanced";
    }

    public record Skill(String tier, double level, double cap, int samples, double dayGain, LocalDate gainDay) {
    }

    public Skill skill(UUID player, String game) {
        return db.sql("SELECT tier, level, cap, samples, day_gain, gain_day FROM agent_game_skill WHERE player_id=? AND game=?").params(player, game)
                .query((rs, i) -> new Skill(rs.getString(1), rs.getDouble(2), rs.getDouble(3), rs.getInt(4), rs.getDouble(5),
                        rs.getDate(6) == null ? null : rs.getDate(6).toLocalDate()))
                .optional().orElseGet(() -> {
                    String tier = tierOf(player);
                    double cap = CAPS.get(tier);
                    return new Skill(tier, Math.round(cap * 0.3 * 1000) / 1000.0, cap, 0, 0, null);
                });
    }

    /** 배틀 행동 능력: level 0 = 쉬움보다 조금 서툼 · 1 = 어려움 (shared/battle-player-rules.json difficulty 와 같은 칸) */
    static Map<String, Object> battleParams(double level) {
        double l = Math.max(0, Math.min(1, level));
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("reactionMs", (int) Math.round(1500 - 950 * l));
        p.put("aimError", Math.round((0.20 - 0.135 * l) * 1000) / 1000.0);
        p.put("burstMs", (int) Math.round(380 + 420 * l));
        p.put("burstPeriodMs", (int) Math.round(3100 - 900 * l));
        return p;
    }

    /** 시연(R04): 모든 에이전트 같은 중간 실력. 쌓인 실력 기록은 지우지 않고 쓰지만 않는다 (끄면 다시 각자 실력) */
    static final double DEMO_MEDIUM_LEVEL = 0.5;
    private com.ssafy.seoulisland.demo.CompanionDemo demo = com.ssafy.seoulisland.demo.CompanionDemo.of(false);

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void demo(com.ssafy.seoulisland.demo.CompanionDemo value) {
        if (value != null) {
            demo = value;
        }
    }

    /** FPS 워커에 넘길 이 에이전트의 배틀 능력 + 표시용 구간 · 레벨 */
    public Map<String, Object> battleProfile(UUID player) {
        if (demo.enabled()) {
            Map<String, Object> p = battleParams(DEMO_MEDIUM_LEVEL);
            p.put("tier", "intermediate");
            p.put("level", DEMO_MEDIUM_LEVEL);
            return p;
        }
        Skill s = skill(player, "battle");
        Map<String, Object> p = battleParams(s.level());
        p.put("tier", s.tier());
        p.put("level", Math.round(s.level() * 1000) / 1000.0);
        return p;
    }

    /** 판 하나의 실제 성적 (0~1): 순위 50% · 생존 시간 비율 30% · 준 피해 20% */
    static double battlePerformance(int placement, int players, double survived, double elapsed, double damage) {
        double rank = players <= 1 ? 1 : 1 - (Math.max(1, Math.min(players, placement)) - 1) / (double) (players - 1);
        double alive = elapsed <= 0 ? 0 : Math.min(1, survived / elapsed);
        double hurt = Math.min(1, damage / 150.0);
        return 0.5 * rank + 0.3 * alive + 0.2 * hurt;
    }

    /** 이 레벨이면 기대하는 성적 (잘하는 에이전트는 더 잘해야 오른다) */
    static double expected(double level) {
        return 0.35 + 0.3 * level;
    }

    /** 반영하지 않을 판 (null 이면 반영): 교전 없이 30초 안에 끝난 판 = 잠수 · 고의 패배 의심 */
    static String ignoreReason(boolean engaged, double survived, boolean left) {
        if (left) return "LEFT_EARLY";
        if (!engaged && survived < 30) return "NO_ENGAGEMENT";
        return null;
    }

    /** 다음 레벨: 기대보다 잘하면 오르고 못하면 조금 내림 · 판당 · 하루 상한 · 구간 상한. 판이 쌓일수록 천천히 */
    static double next(Skill s, double performance, double dayGainSoFar) {
        double rate = 0.10 / (1 + s.samples() / 40.0);
        double delta = rate * (performance - expected(s.level())) + 0.004; // 경험만으로도 아주 조금
        delta = Math.max(-STEP_MAX, Math.min(STEP_MAX, delta));
        if (delta > 0) delta = Math.min(delta, Math.max(0, DAY_GAIN_MAX - dayGainSoFar));
        return Math.max(0, Math.min(s.cap(), s.level() + delta));
    }

    public record BattleRow(UUID player, int placement, int kills, double damage, double survived, boolean left, boolean engaged) {
    }

    /** 배틀 한 판 결과 → 에이전트 숙련도 (에이전트 줄만) */
    public void observeBattle(List<BattleRow> rows, int players, double elapsed) {
        LocalDate today = LocalDate.ofInstant(clock.instant(), KST);
        for (BattleRow r : rows) {
            Skill s = skill(r.player(), "battle");
            double dayGain = today.equals(s.gainDay()) ? s.dayGain() : 0;
            double perf = battlePerformance(r.placement(), players, r.survived(), elapsed, r.damage());
            String ignored = ignoreReason(r.engaged(), r.survived(), r.left());
            if (ignored == null && dayGain >= DAY_GAIN_MAX && perf > expected(s.level())) ignored = "DAY_CAP";
            double after = ignored == null ? next(s, perf, dayGain) : s.level();
            double gain = Math.max(0, after - s.level());
            db.sql("""
                    INSERT INTO agent_game_skill(player_id, game, tier, level, cap, samples, day_gain, gain_day, updated_at)
                    VALUES (?, 'battle', ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT (player_id, game) DO UPDATE SET level=EXCLUDED.level, samples=EXCLUDED.samples, day_gain=EXCLUDED.day_gain,
                      gain_day=EXCLUDED.gain_day, updated_at=EXCLUDED.updated_at
                    """).params(r.player(), s.tier(), after, s.cap(), s.samples() + (ignored == null ? 1 : 0), dayGain + gain, Date.valueOf(today),
                    Timestamp.from(clock.instant())).update();
            Map<String, Object> metrics = new LinkedHashMap<>();
            metrics.put("placement", r.placement());
            metrics.put("players", players);
            metrics.put("kills", r.kills());
            metrics.put("damage", Math.round(r.damage()));
            metrics.put("survived", Math.round(r.survived()));
            metrics.put("elapsed", Math.round(elapsed));
            metrics.put("engaged", r.engaged());
            metrics.put("performance", Math.round(perf * 1000) / 1000.0);
            db.sql("INSERT INTO agent_game_skill_history(player_id, game, before, after, metrics, ignored) VALUES (?, 'battle', ?, ?, CAST(? AS jsonb), ?)")
                    .params(r.player(), s.level(), after, json.writeValueAsString(metrics), ignored).update();
        }
    }

    /** 관리자: 게임별 에이전트 실력 · 최근 성장 기록 */
    public Map<String, Object> adminView(String game, int limit) {
        String g = "racing".equals(game) ? "racing" : "battle";
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("game", g);
        out.put("agents", db.sql("""
                SELECT s.player_id, p.nickname, s.tier, s.level, s.cap, s.samples, s.updated_at FROM agent_game_skill s JOIN players p ON p.id=s.player_id
                WHERE s.game=? ORDER BY s.level DESC LIMIT ?
                """).params(g, Math.max(1, Math.min(300, limit))).query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("playerId", rs.getObject(1, UUID.class));
            m.put("nickname", rs.getString(2));
            m.put("tier", rs.getString(3));
            m.put("level", Math.round(rs.getDouble(4) * 1000) / 1000.0);
            m.put("cap", rs.getDouble(5));
            m.put("samples", rs.getInt(6));
            m.put("updatedAt", rs.getTimestamp(7).toInstant());
            return m;
        }).list());
        out.put("recent", db.sql("""
                SELECT h.at, p.nickname, h.before, h.after, h.metrics::text, h.ignored FROM agent_game_skill_history h JOIN players p ON p.id=h.player_id
                WHERE h.game=? ORDER BY h.at DESC LIMIT 30
                """).param(g).query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("at", rs.getTimestamp(1).toInstant());
            m.put("nickname", rs.getString(2));
            m.put("before", Math.round(rs.getDouble(3) * 1000) / 1000.0);
            m.put("after", Math.round(rs.getDouble(4) * 1000) / 1000.0);
            m.put("metrics", json.readValue(rs.getString(5), Map.class));
            m.put("ignored", rs.getString(6));
            return m;
        }).list());
        return out;
    }
}
