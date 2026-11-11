package com.ssafy.seoulisland.agent;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.npc.NpcThinkBridge;

/**
 * 에이전트 핵심 두뇌 API (docs/agents/core-contract.md).
 *
 * <pre>
 * GET  /api/v1/agent/world-snapshot                           버전 있는 세계 상태 v2                     에이전트만
 * POST /api/v1/agent/actions/precheck { activity, ledgerVersion?, cost?, dedupeKey?, fencingToken? }
 *                                                             → READY | BLOCKED | INVALID (+ code)       에이전트만
 * POST /api/v1/agent/lease { holder, ttlSeconds? }            얻기 · 갱신 → { token, expiresAt }          에이전트만
 * POST /api/v1/agent/lease/release { holder, token }                                                     에이전트만
 * GET  /api/v1/agent/ai-status                                AI 모드 (AI · RULE · PROBE)                에이전트만
 *
 * GET  /api/v1/admin/agents/observability?page&size&q&filter&sort   목록 (filter: all·attention·failing·running·idle·offline,
 *                                                                    sort: nickname·problems·updated)    관리자
 * GET  /api/v1/admin/agents/attention                         같은 원인 5번 이상 실패                     관리자
 * GET  /api/v1/admin/agents/ai-status                                                                    관리자
 * GET  /api/v1/admin/agents/{playerId}/observability          현재 하는 일 → 이유 → 다음 행동             관리자
 * GET  /api/v1/admin/agents/{playerId}/actions?page&size&status   행동 기록 (수명 · 증거 분리)          관리자
 * GET  /api/v1/admin/agents/{playerId}/decisions?page&size    판단 기록 (구조화된 근거)                  관리자
 * GET  /api/v1/admin/agents/{playerId}/ai-timeline?page&size&order&policy&outcome&correlationId&from&to  AI 시민 판단 · 행동 타임라인 (7단계) 관리자
 * GET  /api/v1/admin/agents/{playerId}/world-snapshot         세계 상태 v2 (이벤트를 만들지 않음)         관리자
 * </pre>
 */
@RestController
public class AgentCoreController {

    private final AgentWorldSnapshot snapshots;
    private final AgentLeases leases;
    private final AgentAiGate gate;
    private final AgentObservability observability;
    private final AgentAccounts accounts;
    private final NpcThinkBridge brain;
    private final AdminGuard admins;
    private final AgentAiTimeline timeline;

    public AgentCoreController(AgentWorldSnapshot snapshots, AgentLeases leases, AgentAiGate gate, AgentObservability observability,
            AgentAccounts accounts, NpcThinkBridge brain, AdminGuard admins, AgentAiTimeline timeline) {
        this.timeline = timeline;
        this.snapshots = snapshots;
        this.leases = leases;
        this.gate = gate;
        this.observability = observability;
        this.accounts = accounts;
        this.brain = brain;
        this.admins = admins;
    }

    @GetMapping("/api/v1/agent/world-snapshot")
    public Map<String, Object> snapshot(@CurrentPlayer PlayerPrincipal me) {
        return snapshots.snapshot(me.playerId());
    }

    @PostMapping("/api/v1/agent/actions/precheck")
    public Map<String, Object> precheck(@CurrentPlayer PlayerPrincipal me, @RequestBody AgentWorldSnapshot.PrecheckRequest req) {
        return snapshots.precheck(me.playerId(), req);
    }

    @PostMapping("/api/v1/agent/lease")
    public Map<String, Object> lease(@CurrentPlayer PlayerPrincipal me, @RequestBody AgentLeases.LeaseRequest req) {
        return leases.acquire(me.playerId(), req);
    }

    @PostMapping("/api/v1/agent/lease/release")
    public Map<String, Object> release(@CurrentPlayer PlayerPrincipal me, @RequestBody AgentLeases.ReleaseRequest req) {
        return leases.release(me.playerId(), req);
    }

    @GetMapping("/api/v1/agent/ai-status")
    public Map<String, Object> aiStatus(@CurrentPlayer PlayerPrincipal me) {
        if (!accounts.isAgent(me.playerId()))
            throw new com.ssafy.seoulisland.mvp.ApiProblem(403, "NOT_AN_AGENT", "에이전트 계정만 쓸 수 있습니다.");
        return aiStatus();
    }

    /** 릴레이가 꺼져 있으면 차단기 상태와 상관없이 RULE 로 보인다 (판단 · 채팅이 실제로 규칙으로 가는 것과 같게) */
    Map<String, Object> aiStatus() {
        Map<String, Object> s = new LinkedHashMap<>(gate.status());
        boolean relay = brain.available();
        s.put("relayOnline", relay);
        if (!relay) {
            s.put("mode", AgentAiGate.Mode.RULE.name());
            s.put("reason", "relay_offline");
        }
        return s;
    }

    @GetMapping("/api/v1/admin/agents/observability")
    public Map<String, Object> list(@CurrentPlayer PlayerPrincipal me, @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size, @RequestParam(required = false) String q,
            @RequestParam(required = false) String filter, @RequestParam(required = false) String sort) {
        admins.require(me.accountId());
        return observability.list(page, size, q, filter, sort);
    }

    @GetMapping("/api/v1/admin/agents/attention")
    public Map<String, Object> attention(@CurrentPlayer PlayerPrincipal me) {
        admins.require(me.accountId());
        return observability.attention();
    }

    @GetMapping("/api/v1/admin/agents/ai-status")
    public Map<String, Object> adminAiStatus(@CurrentPlayer PlayerPrincipal me) {
        admins.require(me.accountId());
        return aiStatus();
    }

    @GetMapping("/api/v1/admin/agents/{playerId}/observability")
    public Map<String, Object> detail(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID playerId) {
        admins.require(me.accountId());
        return observability.detail(playerId);
    }

    @GetMapping("/api/v1/admin/agents/{playerId}/actions")
    public Map<String, Object> actions(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID playerId,
            @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "20") int size,
            @RequestParam(required = false) String status) {
        admins.require(me.accountId());
        return observability.actions(playerId, page, size, status);
    }

    @GetMapping("/api/v1/admin/agents/{playerId}/decisions")
    public Map<String, Object> decisions(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID playerId,
            @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "20") int size) {
        admins.require(me.accountId());
        return observability.decisions(playerId, page, size);
    }

    @GetMapping("/api/v1/admin/agents/{playerId}/ai-timeline")
    public Map<String, Object> aiTimeline(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID playerId,
            @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "20") int size,
            @RequestParam(required = false) String order, @RequestParam(required = false) String policy,
            @RequestParam(required = false) String outcome, @RequestParam(required = false) UUID correlationId,
            @RequestParam(required = false) java.time.Instant from, @RequestParam(required = false) java.time.Instant to) {
        admins.require(me.accountId());
        return timeline.timeline(playerId, new AgentAiTimeline.Query(page, size, order, policy, outcome, correlationId, from, to));
    }

    @GetMapping("/api/v1/admin/agents/{playerId}/world-snapshot")
    public Map<String, Object> adminSnapshot(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID playerId) {
        admins.require(me.accountId());
        return snapshots.adminSnapshot(playerId);
    }
}
