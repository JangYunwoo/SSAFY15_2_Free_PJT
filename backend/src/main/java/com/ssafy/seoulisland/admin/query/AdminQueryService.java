package com.ssafy.seoulisland.admin.query;

import com.ssafy.seoulisland.mvp.ApiProblem;
import java.sql.ResultSet;
import java.sql.ResultSetMetaData;
import java.sql.SQLException;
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
 * DB 빠른 조회 프리셋 (server-scale-and-admin.md F-4). 관리자는 매개변수(숫자)만 넣는다 — SQL 은 여기 고정.
 * 모두 읽기 전용 트랜잭션 · 5초 제한 · 최대 500줄. 결과는 칼럼 + 줄 (화면이 표 · CSV 로).
 */
@Service
public class AdminQueryService {

    static final int MAX_ROWS = 500;

    /** 정수 매개변수 하나 */
    public record Param(String name, String label, int def, int min, int max) {}

    public record Preset(String id, String title, String description, List<Param> params, String sql) {}

    private static Param days(int def) {
        return new Param("days", "최근 며칠", def, 1, 90);
    }

    private static Param limit(int def) {
        return new Param("limit", "몇 줄", def, 1, MAX_ROWS);
    }

    static final List<Preset> PRESETS = List.of(
            new Preset("recent-signups", "최근 가입", "최근 N일 가입한 회원 (새 순)", List.of(days(7), limit(200)), """
                    SELECT p.id, p.nickname, p.created_at, a.status, a.role, p.coin_balance
                      FROM players p JOIN accounts a ON a.id = p.account_id
                     WHERE p.created_at >= now() - make_interval(days => :days)
                     ORDER BY p.created_at DESC LIMIT :limit
                    """),
            new Preset("top-coins", "코인 상위", "잔액이 많은 일반 회원", List.of(limit(50)), """
                    SELECT p.id, p.nickname, p.coin_balance, p.created_at
                      FROM players p JOIN accounts a ON a.id = p.account_id
                     WHERE a.role = 'USER' ORDER BY p.coin_balance DESC LIMIT :limit
                    """),
            new Preset("coin-spikes", "코인 급증", "최근 N일 동안 들어온 냥(+)이 기준 이상인 사람 · 가장 많이 들어온 까닭",
                    List.of(days(1), new Param("min", "기준 냥", 10_000, 1, 1_000_000_000), limit(100)), """
                    SELECT t.player_id, p.nickname, SUM(t.amount) AS gained, count(*) AS lines,
                           (SELECT x.reason_type FROM coin_transactions x WHERE x.player_id = t.player_id AND x.amount > 0
                               AND x.created_at >= now() - make_interval(days => :days)
                             GROUP BY x.reason_type ORDER BY SUM(x.amount) DESC LIMIT 1) AS top_reason
                      FROM coin_transactions t JOIN players p ON p.id = t.player_id
                     WHERE t.amount > 0 AND t.created_at >= now() - make_interval(days => :days)
                     GROUP BY t.player_id, p.nickname HAVING SUM(t.amount) >= :min
                     ORDER BY gained DESC LIMIT :limit
                    """),
            new Preset("minigame-outliers", "미니게임 점수 이상치", "게임별 점수 상위 0.1% 판 (S9 판 티켓, 받아들인 판 · 옛 클라이언트)",
                    List.of(days(30), limit(200)), """
                    WITH r AS (
                      SELECT * FROM minigame_runs
                       WHERE status IN ('ACCEPTED', 'LEGACY') AND score IS NOT NULL
                         AND submitted_at >= now() - make_interval(days => :days)
                    ), cut AS (
                      SELECT game_id, percentile_cont(0.999) WITHIN GROUP (ORDER BY score) AS p999, count(*) AS runs
                        FROM r GROUP BY game_id
                    )
                    SELECT r.game_id, r.player_id, p.nickname, r.score, round(cut.p999::numeric, 1) AS p999, cut.runs,
                           r.awarded_coins, r.status, EXTRACT(EPOCH FROM r.submitted_at - r.started_at)::int AS seconds, r.submitted_at
                      FROM r JOIN cut ON cut.game_id = r.game_id JOIN players p ON p.id = r.player_id
                     WHERE r.score >= cut.p999
                     ORDER BY r.game_id, r.score DESC LIMIT :limit
                    """),
            new Preset("minigame-coins", "미니게임 하루 코인 상위", "최근 N일 미니게임으로 받은 냥이 많은 사람", List.of(days(1), limit(50)), """
                    SELECT r.player_id, p.nickname, SUM(r.awarded_coins) AS coins, count(*) AS runs, count(DISTINCT r.game_id) AS games
                      FROM minigame_runs r JOIN players p ON p.id = r.player_id
                     WHERE r.status = 'ACCEPTED' AND r.submitted_at >= now() - make_interval(days => :days)
                     GROUP BY r.player_id, p.nickname ORDER BY coins DESC LIMIT :limit
                    """),
            new Preset("game-rejections", "점수 제출 거절 (까닭별)", "판 티켓 검증에서 거절된 제출 — 게임 · 까닭별 수",
                    List.of(days(7)), """
                    SELECT game_id, reject_reason, count(*) AS rejected, count(DISTINCT player_id) AS players, max(submitted_at) AS last_at
                      FROM minigame_runs
                     WHERE status = 'REJECTED' AND submitted_at >= now() - make_interval(days => :days)
                     GROUP BY game_id, reject_reason ORDER BY rejected DESC LIMIT 500
                    """),
            new Preset("game-rejections-by-player", "점수 제출 거절 많은 사람", "거절이 많은 회원 (부정 의심 · 기준 조정)",
                    List.of(days(7), limit(50)), """
                    SELECT r.player_id, p.nickname, count(*) AS rejected,
                           string_agg(DISTINCT r.reject_reason, ', ') AS reasons, string_agg(DISTINCT r.game_id, ', ') AS games
                      FROM minigame_runs r JOIN players p ON p.id = r.player_id
                     WHERE r.status = 'REJECTED' AND r.submitted_at >= now() - make_interval(days => :days)
                     GROUP BY r.player_id, p.nickname ORDER BY rejected DESC LIMIT :limit
                    """),
            new Preset("stale-player-reports", "오래 처리 안 된 주민 신고", "N시간 넘게 열린 신고 (오래된 순)",
                    List.of(new Param("hours", "몇 시간 넘게", 24, 1, 24 * 90), limit(200)), """
                    SELECT r.id, r.created_at, r.type, t.nickname AS target,
                           COALESCE(rp.nickname, CASE r.source
                               WHEN 'PROFANITY' THEN '욕설 필터 자동 신고'
                               WHEN 'LAYA' THEN 'Laya 자동 신고'
                               ELSE '알 수 없는 신고자' END) AS reporter,
                           r.description,
                           round(EXTRACT(EPOCH FROM now() - r.created_at) / 3600) AS hours_open
                      FROM player_reports r JOIN players t ON t.id = r.target_player_id
                      LEFT JOIN players rp ON rp.id = r.reporter_player_id
                     WHERE r.status = 'OPEN' AND r.created_at < now() - make_interval(hours => :hours)
                     ORDER BY r.created_at LIMIT :limit
                    """),
            new Preset("stale-tickets", "오래 처리 안 된 버그 · 의견", "N시간 넘게 NEW · TRIAGED 인 티켓",
                    List.of(new Param("hours", "몇 시간 넘게", 48, 1, 24 * 90), limit(200)), """
                    SELECT f.id, f.created_at, f.category, f.status, f.priority, f.title, p.nickname AS reporter
                      FROM feedback_tickets f JOIN players p ON p.id = f.player_id
                     WHERE f.status IN ('NEW', 'TRIAGED') AND f.created_at < now() - make_interval(hours => :hours)
                     ORDER BY f.created_at LIMIT :limit
                    """),
            new Preset("open-content-reports", "열린 디자인 신고", "디자인 버전별 열린 신고 수", List.of(limit(100)), """
                    SELECT r.design_version_id, d.title, v.moderation_status, count(*) AS reports, min(r.created_at) AS first_at
                      FROM content_reports r JOIN design_versions v ON v.id = r.design_version_id JOIN designs d ON d.id = v.design_id
                     WHERE r.status = 'OPEN' GROUP BY r.design_version_id, d.title, v.moderation_status
                     ORDER BY reports DESC, first_at LIMIT :limit
                    """),
            new Preset("failed-generation", "실패한 생성 작업", "최근 N일 FAILED · TIMEOUT 생성 작업", List.of(days(7), limit(200)), """
                    SELECT g.id, g.created_at, g.job_type, g.status, g.error_code, g.error_message, g.attempt_count, p.nickname AS requester
                      FROM generation_jobs g JOIN players p ON p.id = g.requester_player_id
                     WHERE g.status IN ('FAILED', 'TIMEOUT') AND g.created_at >= now() - make_interval(days => :days)
                     ORDER BY g.created_at DESC LIMIT :limit
                    """),
            new Preset("npc-notes-reported", "신고 많은 NPC 노트", "쉬는 모드 노트별 대사 신고 수 (고칠 노트 찾기)", List.of(days(30), limit(100)), """
                    SELECT note_id, npc_code, count(*) AS reports, count(DISTINCT player_id) AS players,
                           (array_agg(speech ORDER BY created_at DESC))[1] AS last_speech, max(created_at) AS last_at
                      FROM npc_reports
                     WHERE note_id IS NOT NULL AND created_at >= now() - make_interval(days => :days)
                     GROUP BY note_id, npc_code ORDER BY reports DESC LIMIT :limit
                    """),
            new Preset("npc-reports-by-npc", "주민별 대사 신고", "주민 · 모드별 신고 수 (대화 모드 LLM 문제 찾기)", List.of(days(30)), """
                    SELECT npc_code, mode, count(*) AS reports, count(DISTINCT player_id) AS players, max(created_at) AS last_at
                      FROM npc_reports WHERE created_at >= now() - make_interval(days => :days)
                     GROUP BY npc_code, mode ORDER BY reports DESC LIMIT 500
                    """),
            new Preset("active-sanctions", "지금 유효한 제재", "채팅 금지 · 이용 정지 (끝나는 시각 순)", List.of(limit(200)), """
                    SELECT s.id, p.nickname, s.type, s.starts_at, s.ends_at, s.reason, i.nickname AS issued_by
                      FROM sanctions s JOIN players p ON p.id = s.player_id JOIN players i ON i.id = s.issued_by
                     WHERE s.type IN ('CHAT_MUTE', 'GAME_BAN') AND s.revoked_at IS NULL
                       AND s.starts_at <= now() AND (s.ends_at IS NULL OR s.ends_at > now())
                     ORDER BY s.ends_at NULLS LAST LIMIT :limit
                    """),
            new Preset("admin-coin", "관리자 지급 · 회수", "최근 N일 관리자 냥 이동 (단건 · 우편 · 캠페인)", List.of(days(7), limit(200)), """
                    SELECT ct.created_at, bo.operation_type, p.nickname AS player, ct.amount, ct.balance_after,
                           CASE WHEN bo.operation_type = 'ADMIN_CAMPAIGN' THEN NULL ELSE ap.nickname END AS admin
                      FROM coin_transactions ct JOIN players p ON p.id = ct.player_id
                      LEFT JOIN business_operations bo ON bo.id = ct.business_operation_id
                      LEFT JOIN players ap ON ap.id = bo.actor_player_id
                     WHERE ct.reason_type = 'ADMIN_ADJUSTMENT' AND ct.created_at >= now() - make_interval(days => :days)
                     ORDER BY ct.created_at DESC LIMIT :limit
                    """),
            new Preset("long-sessions", "아주 긴 접속", "N시간 넘게 이어진 세션 (켜 두고 자리 비움 · 봇 의심)",
                    List.of(new Param("hours", "몇 시간 넘게", 6, 1, 72), days(7), limit(100)), """
                    SELECT s.player_id, p.nickname, s.started_at, COALESCE(s.ended_at, s.last_seen_at) AS until,
                           round(EXTRACT(EPOCH FROM COALESCE(s.ended_at, s.last_seen_at) - s.started_at) / 3600, 1) AS hours, s.end_reason
                      FROM play_sessions s JOIN players p ON p.id = s.player_id
                     WHERE s.started_at >= now() - make_interval(days => :days)
                       AND COALESCE(s.ended_at, s.last_seen_at) - s.started_at > make_interval(hours => :hours)
                     ORDER BY hours DESC LIMIT :limit
                    """));

    private final JdbcClient db;

    public AdminQueryService(JdbcClient db) {
        this.db = db;
    }

    /** 목록 (SQL 은 보여 주되 바꿀 수는 없다) */
    public List<Map<String, Object>> presets() {
        return PRESETS.stream().map(p -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", p.id());
            m.put("title", p.title());
            m.put("description", p.description());
            m.put("params", p.params());
            m.put("sql", p.sql().strip());
            return m;
        }).toList();
    }

    /** 매개변수는 정수만 · 범위 밖이면 400 */
    @Transactional(readOnly = true)
    public Map<String, Object> run(String id, Map<String, String> raw) {
        Preset preset = PRESETS.stream().filter(p -> p.id().equals(id)).findFirst()
                .orElseThrow(() -> new ApiProblem(404, "NOT_FOUND", "없는 조회예요."));
        Map<String, Object> args = new LinkedHashMap<>();
        for (Param p : preset.params()) {
            String v = raw == null ? null : raw.get(p.name());
            int n;
            try {
                n = v == null || v.isBlank() ? p.def() : Integer.parseInt(v.strip());
            } catch (NumberFormatException e) {
                throw new ApiProblem(400, "INVALID_PARAM", p.label() + " 은(는) 숫자로 넣어 주세요.");
            }
            if (n < p.min() || n > p.max()) {
                throw new ApiProblem(400, "INVALID_PARAM", p.label() + " 은(는) " + p.min() + "~" + p.max() + " 사이로 넣어 주세요.");
            }
            args.put(p.name(), n);
        }
        db.sql("SET LOCAL statement_timeout = '5s'").update();
        Map<String, Object> out = db.sql(preset.sql()).params(args)
                .query((org.springframework.jdbc.core.ResultSetExtractor<Map<String, Object>>) AdminQueryService::table);
        out.put("id", preset.id());
        out.put("title", preset.title());
        out.put("params", args);
        return out;
    }

    /** 결과 → {columns, rows, truncated}. 시각 · uuid 는 글자로, 500줄까지 */
    static Map<String, Object> table(ResultSet rs) throws SQLException {
        ResultSetMetaData md = rs.getMetaData();
        List<String> columns = new ArrayList<>();
        for (int i = 1; i <= md.getColumnCount(); i++) {
            columns.add(md.getColumnLabel(i));
        }
        List<List<Object>> rows = new ArrayList<>();
        boolean truncated = false;
        while (rs.next()) {
            if (rows.size() >= MAX_ROWS) {
                truncated = true;
                break;
            }
            List<Object> row = new ArrayList<>(columns.size());
            for (int i = 1; i <= columns.size(); i++) {
                row.add(cell(rs.getObject(i)));
            }
            rows.add(row);
        }
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("columns", columns);
        m.put("rows", rows);
        m.put("truncated", truncated);
        return m;
    }

    static Object cell(Object v) {
        if (v == null || v instanceof Number || v instanceof Boolean || v instanceof String) {
            return v;
        }
        if (v instanceof Timestamp t) {
            return t.toInstant().toString();
        }
        if (v instanceof UUID u) {
            return u.toString();
        }
        if (v instanceof java.sql.Array a) {
            try {
                return java.util.Arrays.stream((Object[]) a.getArray()).map(AdminQueryService::cell).toList();
            } catch (SQLException | ClassCastException e) {
                return String.valueOf(v);
            }
        }
        return String.valueOf(v);
    }
}
