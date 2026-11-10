package com.ssafy.seoulisland.agent;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.admin.AdminAuditLog;
import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.admin.AdminWrite;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;

import tools.jackson.databind.json.JsonMapper;

/**
 * 관리자 운영 화면 API (로드맵 11단계).
 *
 * <pre>
 * GET  /api/v1/admin/agents/board                  표 · 경고 · 콘텐츠 참여
 * GET  /api/v1/admin/agents/{playerId}/detail      목표 사슬 · 타임라인 · 7일 분포 · 자산 · 기억 · 관계 · 관리자 개입
 * POST /api/v1/admin/agents/full                   { card:{…}, reason }  전체 카드로 만들기 (검사: AgentCardRules)
 * POST /api/v1/admin/agents/command-mode           { playerIds, mode: once|prefer|clear|autonomous, activity?, place?, hours?, reason }
 * </pre>
 */
@RestController
public class AgentBoardController {

    /** 당분간 우선할 수 있는 활동 (실행기 행동 선택 가중치 ×3) */
    static final Set<String> PREFER = Set.of("fishing", "farming", "minigame", "explore", "casino", "together", "story", "sell");

    private final AgentBoard board;
    private final AgentAccounts accounts;
    private final AgentMind mind;
    private final JdbcClient db;
    private final JsonMapper json;
    private final AdminGuard admins;
    private final AdminAuditLog audit;
    private final AgentBoardPage pages;
    private final AgentMovement movement;
    private final AgentRoster roster;

    public AgentBoardController(AgentBoard board, AgentAccounts accounts, AgentMind mind, JdbcClient db, JsonMapper json, AdminGuard admins,
            AdminAuditLog audit, AgentBoardPage pages, AgentMovement movement, AgentRoster roster) {
        this.pages = pages;
        this.movement = movement;
        this.board = board;
        this.accounts = accounts;
        this.mind = mind;
        this.db = db;
        this.json = json;
        this.admins = admins;
        this.audit = audit;
        this.roster = roster;
    }

    public record FullCreate(Map<String, Object> card, String reason) {
    }

    public record CommandMode(List<UUID> playerIds, String mode, String activity, String place, Integer hours, String reason) {
    }

    public record AgentRename(String nickname, String reason) {
    }

    public record AgentRemove(String reason) {
    }

    @GetMapping("/api/v1/admin/agents/board")
    public Map<String, Object> board(@CurrentPlayer PlayerPrincipal me) {
        admins.require(me.accountId());
        return board.board();
    }

    /**
     * 목록 서버 페이지네이션 (터미널 2 §4): page · size(5~100) · q 이름 · status(all|online|offline|disabled|duty) · place ·
     * goal 목표 글자 · problem(all|any|high|none) · sort(problems|name|progress|recent)
     */
    @GetMapping("/api/v1/admin/agents/board/page")
    public Map<String, Object> page(@CurrentPlayer PlayerPrincipal me, @RequestParam(required = false) Integer page,
            @RequestParam(required = false) Integer size, @RequestParam(required = false) String q, @RequestParam(required = false) String status,
            @RequestParam(required = false) String place, @RequestParam(required = false) String goal,
            @RequestParam(required = false) String problem, @RequestParam(required = false) String sort) {
        admins.require(me.accountId());
        return pages.page(new AgentBoardPage.Query(page, size, q, status, place, goal, problem, sort));
    }

    @AdminWrite("AGENT_RENAME")
    @PatchMapping("/api/v1/admin/agents/{playerId}")
    public Map<String, Object> rename(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID playerId,
            @RequestBody(required = false) AgentRename req) {
        admins.require(me.accountId());
        if (req == null) throw new ApiProblem(400, "INVALID_NICKNAME", "새 닉네임이 필요합니다.");
        AgentAccounts.AgentChange changed = accounts.rename(playerId, req.nickname());
        pages.invalidate();
        audit.record(me.playerId(), "AGENT_RENAME", "PLAYER", playerId, reason(req.reason()),
                Map.of("nickname", changed.nickname()));
        return Map.of("playerId", playerId, "nickname", changed.nickname(), "changed", true);
    }

    @AdminWrite("AGENT_DELETE")
    @DeleteMapping("/api/v1/admin/agents/{playerId}")
    public Map<String, Object> remove(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID playerId,
            @RequestBody(required = false) AgentRemove req) {
        admins.require(me.accountId());
        AgentAccounts.AgentChange changed = accounts.retire(playerId);
        pages.invalidate();
        audit.record(me.playerId(), "AGENT_DELETE", "PLAYER", playerId, reason(req == null ? null : req.reason()),
                Map.of("nickname", changed.nickname(), "softDelete", true));
        return Map.of("playerId", playerId, "nickname", changed.nickname(), "deleted", true);
    }

    /** 이동 관측 (작업지시 1번): 이동 중 · 서 있음 · 수단별 수 · 막힌 에이전트(오래된 순) · 붐비는 10m 칸 */
    @GetMapping("/api/v1/admin/agents/movement")
    public Map<String, Object> movement(@CurrentPlayer PlayerPrincipal me) {
        admins.require(me.accountId());
        return movement.summary();
    }

    @GetMapping("/api/v1/admin/agents/{playerId}/detail")
    public Map<String, Object> detail(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID playerId) {
        admins.require(me.accountId());
        return board.detail(playerId);
    }

    @AdminWrite("AGENT_CREATE")
    @PostMapping("/api/v1/admin/agents/full")
    public Map<String, Object> create(@CurrentPlayer PlayerPrincipal me, @RequestBody FullCreate req) {
        admins.require(me.accountId());
        String reason = reason(req == null ? null : req.reason());
        Map<String, Object> result = accounts.createFullCard(req.card());
        audit.record(me.playerId(), "AGENT_CREATE", "AGENT_CARD", result.get("loginId"), reason, result);
        pages.invalidate();
        return result;
    }

    /**
     * 명령 모드: once 지금 한 번 실행(기존 지시) · prefer 당분간 우선(hours 동안 가중치) · clear 강제 지시 해제 · autonomous 완전 자율
     * (지시 · 우선 · 성향 덮어쓰기를 모두 지움)
     */
    @AdminWrite("AGENT_COMMAND_MODE")
    @PostMapping("/api/v1/admin/agents/command-mode")
    @Transactional
    public Map<String, Object> commandMode(@CurrentPlayer PlayerPrincipal me, @RequestBody CommandMode req) {
        admins.require(me.accountId());
        if (req == null || req.mode() == null) throw new ApiProblem(400, "INVALID_MODE", "모드가 필요합니다.");
        String reason = reason(req.reason());
        List<UUID> ids = req.playerIds() == null ? List.of() : new ArrayList<>(new LinkedHashSet<>(req.playerIds()));
        if (ids.isEmpty() || ids.size() > 100 || ids.stream().anyMatch(id -> !accounts.isAgent(id)))
            throw new ApiProblem(400, "INVALID_PLAYERS", "에이전트를 1~100명 선택해 주세요.");
        List<UUID> clockedIn = List.of();
        if (Set.of("once", "prefer").contains(req.mode())) {
            Map<UUID, AgentRoster.Duty> duty = roster.dutySnapshot();
            clockedIn = ids.stream().filter(id -> !duty.getOrDefault(id, new AgentRoster.Duty(false, null, "상태 없음")).onDuty()).toList();
            if (!clockedIn.isEmpty()) roster.setDuty(me.playerId(), clockedIn, true);
        }
        List<Map<String, Object>> results = new ArrayList<>();
        for (UUID id : ids) {
            results.add(switch (req.mode()) {
                case "once" -> mind.setControl(id, new AgentMind.ControlRequest(req.activity(), req.place(), null, reason, null));
                case "prefer" -> prefer(id, req.activity(), req.hours());
                case "clear" -> {
                    mind.setControl(id, new AgentMind.ControlRequest("auto", null, null, reason, null));
                    yield settings(id, "{\"priority\": null}");
                }
                case "autonomous" -> {
                    db.sql("""
                            INSERT INTO agent_runtime_controls(player_id,forced_activity,stats,settings,updated_at) VALUES (?, NULL, '{}'::jsonb, '{}'::jsonb, now())
                            ON CONFLICT (player_id) DO UPDATE SET forced_activity=NULL, stats='{}'::jsonb,
                              settings=(agent_runtime_controls.settings - 'priority'), updated_at=now()
                            """).param(id).update();
                    yield Map.of("playerId", id, "mode", "autonomous");
                }
                default -> throw new ApiProblem(400, "INVALID_MODE", "once · prefer · clear · autonomous 중 하나입니다.");
            });
        }
        Map<String, Object> out = Map.of("mode", req.mode(), "count", results.size(), "results", results,
                "clockedIn", clockedIn.size());
        pages.invalidate();
        audit.record(me.playerId(), "AGENT_COMMAND_MODE", "AGENT_GROUP", null, reason, Map.of("mode", req.mode(), "count", results.size(),
                "activity", String.valueOf(req.activity())));
        return out;
    }

    private Map<String, Object> prefer(UUID id, String activity, Integer hours) {
        if (activity == null || !PREFER.contains(activity)) throw new ApiProblem(400, "INVALID_ACTIVITY", "당분간 우선할 수 없는 행동입니다.");
        int h = hours == null ? 2 : hours;
        if (h < 1 || h > 24) throw new ApiProblem(400, "INVALID_HOURS", "1~24시간입니다.");
        Map<String, Object> priority = new LinkedHashMap<>();
        priority.put("activity", activity);
        priority.put("until", Instant.now().plus(h, ChronoUnit.HOURS).toString());
        return settings(id, json.writeValueAsString(Map.of("priority", priority)));
    }

    private Map<String, Object> settings(UUID id, String patch) {
        db.sql("""
                INSERT INTO agent_runtime_controls(player_id,settings,updated_at) VALUES (?, CAST(? AS jsonb), now())
                ON CONFLICT (player_id) DO UPDATE SET settings=agent_runtime_controls.settings || EXCLUDED.settings, updated_at=now()
                """).params(id, patch).update();
        return Map.of("playerId", id, "settings", json.readTree(patch));
    }

    private static String reason(String value) {
        String reason = value == null ? "" : value.strip();
        if (reason.length() < 2 || reason.length() > 500) throw new ApiProblem(400, "INVALID_REASON", "사유는 2~500자입니다.");
        return reason;
    }
}
