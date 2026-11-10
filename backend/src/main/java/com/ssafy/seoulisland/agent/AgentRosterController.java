package com.ssafy.seoulisland.agent;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.admin.AdminAuditLog;
import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.admin.AdminWrite;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 에이전트 교대 출근 API (2026-11-07).
 *
 * <pre>
 * GET /api/v1/agent/duty                 → { onDuty, until, reason, mode, forcedOnDuty, version }  에이전트만 (실행기가 15초마다, 읽은 버전을 남긴다)
 * GET /api/v1/admin/agents/workforce     → { mode, targetOnline, shiftHours, agents, expectedOnDuty, onDutyNow, onDuty[],
 *                                            version, fixedOn, fixedOff, nextSwitchAt, disabled, delivery{acked,waiting,failed,targets,confirmed,notReached[]} }
 * PUT /api/v1/admin/agents/workforce     { mode?: auto|all_in|all_out|fixed, targetOnline?, shiftHours?, fixedOn?: "HH:MM", fixedOff?: "HH:MM",
 *                                          populationTarget?, reason }
 * GET  /api/v1/admin/agents/population-status → { target, cards, allCards, online, recent{runs,created,failed,retried}, lastRun, lastFailure }
 * POST /api/v1/admin/agents/population-fill { reason }  에이전트 수 목표까지 지금 채우기 (한 번에 최대 25명)
 * POST /api/v1/admin/agents/duty            { playerIds, onDuty: true|false|null, reason } 개별 즉시 출퇴근 · 자동 복귀 (전체 설정 버전은 그대로)
 * GET  /api/v1/admin/agents/{id}/duty       → { online, onDuty, mode, reason, individual: in|out|auto, changedAt,
 *                                              runner{state: applied|waiting|stale|none, seenAt, onDuty} }  한 명의 접속 · 출근 · 실행기 반영
 * </pre>
 */
@RestController
public class AgentRosterController {

    public record DutyChange(List<UUID> playerIds, Boolean onDuty, String reason) {
    }

    private final AgentRoster roster;
    private final AgentAutoPopulation population;
    private final AgentAccounts accounts;
    private final AdminGuard admins;
    private final AdminAuditLog audit;

    public AgentRosterController(AgentRoster roster, AgentAutoPopulation population, AgentAccounts accounts, AdminGuard admins, AdminAuditLog audit) {
        this.roster = roster;
        this.population = population;
        this.accounts = accounts;
        this.admins = admins;
        this.audit = audit;
    }

    @GetMapping("/api/v1/agent/duty")
    public Map<String, Object> duty(@CurrentPlayer PlayerPrincipal me) {
        if (!accounts.isAgent(me.playerId())) throw new ApiProblem(403, "NOT_AN_AGENT", "에이전트 계정만 쓸 수 있습니다.");
        AgentRoster.Duty d = roster.dutyOf(me.playerId());
        long version = roster.settings().version();
        roster.ack(me.playerId(), version, d.onDuty());
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("onDuty", d.onDuty());
        out.put("until", d.until());
        out.put("reason", d.reason());
        out.put("mode", d.mode());
        out.put("forcedOnDuty", d.forced());
        out.put("version", version);
        return out;
    }

    @GetMapping("/api/v1/admin/agents/workforce")
    public Map<String, Object> view(@CurrentPlayer PlayerPrincipal me) {
        admins.require(me.accountId());
        return roster.view();
    }

    @AdminWrite("AGENT_WORKFORCE")
    @PutMapping("/api/v1/admin/agents/workforce")
    public Map<String, Object> update(@CurrentPlayer PlayerPrincipal me, @RequestBody Map<String, Object> body) {
        admins.require(me.accountId());
        Map<String, Object> in = body == null ? Map.of() : body;
        AgentRoster.Settings s = roster.update(me.playerId(), in);
        audit.record(me.playerId(), "AGENT_WORKFORCE", "AGENT", null, String.valueOf(in.getOrDefault("reason", "교대 출근 설정")),
                Map.of("mode", s.mode(), "targetOnline", s.targetOnline(), "shiftHours", s.shiftHours(),
                        "fixedOn", AgentRoster.clockText(s.fixedOnMinute()), "fixedOff", AgentRoster.clockText(s.fixedOffMinute()),
                        "version", s.version(), "populationTarget", in.getOrDefault("populationTarget", "unchanged")));
        return roster.view();
    }

    @AdminWrite("AGENT_DUTY_CHANGE")
    @PostMapping("/api/v1/admin/agents/duty")
    public Map<String, Object> dutyChange(@CurrentPlayer PlayerPrincipal me, @RequestBody(required = false) DutyChange body) {
        admins.require(me.accountId());
        if (body == null) throw new ApiProblem(400, "INVALID_PLAYERS", "에이전트를 선택해 주세요.");
        int changed = roster.setDuty(me.playerId(), body.playerIds(), body.onDuty());
        String mode = body.onDuty() == null ? "auto" : body.onDuty() ? "in" : "out";
        audit.record(me.playerId(), "AGENT_DUTY_CHANGE", "AGENT_GROUP", null,
                body.reason() == null ? "에이전트 출퇴근 변경" : body.reason(), Map.of("mode", mode, "count", changed));
        Map<String, Object> out = new LinkedHashMap<>(roster.view());
        out.put("changed", changed);
        out.put("dutyMode", mode);
        return out;
    }

    /** 상세 [운영 명령] 출퇴근: 이 에이전트 한 명의 접속 여부 / 출근 여부 / 실행기 반영 여부 */
    @GetMapping("/api/v1/admin/agents/{playerId}/duty")
    public Map<String, Object> dutyStatus(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID playerId) {
        admins.require(me.accountId());
        return roster.dutyStatus(playerId);
    }

    /** 에이전트 수 채우기 상태: 목표 · 카드 수 · 접속 수 · 최근 24시간 성공/실패 · 마지막 실패 이유 */
    @GetMapping("/api/v1/admin/agents/population-status")
    public Map<String, Object> populationStatus(@CurrentPlayer PlayerPrincipal me) {
        admins.require(me.accountId());
        return population.status();
    }

    @AdminWrite("AGENT_POPULATION_FILL")
    @PostMapping("/api/v1/admin/agents/population-fill")
    public Map<String, Object> fill(@CurrentPlayer PlayerPrincipal me, @RequestBody(required = false) Map<String, Object> body) {
        admins.require(me.accountId());
        Map<String, Object> result = population.fill(25, new java.util.Random());
        audit.record(me.playerId(), "AGENT_POPULATION_FILL", "AGENT", null,
                String.valueOf(body == null ? "에이전트 수 채우기" : body.getOrDefault("reason", "에이전트 수 채우기")), result);
        return result;
    }
}
