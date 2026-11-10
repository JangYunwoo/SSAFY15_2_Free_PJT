package com.ssafy.seoulisland.agent;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.admin.AdminAuditLog;
import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.admin.AdminWrite;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 상황별 대화 후보 API (로드맵 13단계).
 *
 * <pre>
 * POST /api/v1/agent/dialogue/classify   { text, myName? } → { intent }                                    에이전트만
 * POST /api/v1/agent/dialogue/select     { messageId, text, speaker, activity, place?, goal?, speechStyle?, personaTags? }
 *                                        → { intent, reply|null, meaningGroup, needsAi, why, duplicate? }   에이전트만 (분류 · 선택 · 사용 기록 한 트랜잭션)
 * POST /api/v1/agent/dialogue/small-talk { speechStyle, activity?, languages?, primaryLanguage?, koreanLevel? } → { text|null }  유저 채팅에서 배운 잡담 · 에이전트만
 * POST /api/v1/agent/dialogue/usage      { messageId, speaker, intent, text }  AI 즉석 문장도 기록     에이전트만
 * GET  /api/v1/admin/agent-utterances?intent=&style=&status=&q=
 * POST /api/v1/admin/agent-utterances                  직접 추가 (자동 검증 · 검토함)
 * PUT  /api/v1/admin/agent-utterances/{id}             수정 (다시 검토)
 * POST /api/v1/admin/agent-utterances/{id}/approve · /{id}/disable · /approve-bulk
 * POST /api/v1/admin/agent-utterances/generate         { intent, speechStyle, count, personaTags, reason } 비동기 생성 줄
 * GET  /api/v1/admin/agent-utterances/metrics?hours=24
 * GET  /api/v1/admin/agents/{playerId}/replies          최근 50개 답과 선택 이유
 * POST /api/v1/admin/agent-utterances/replay            같은 입력으로 선택 재현 (기록 안 함)
 * </pre>
 */
@RestController
public class AgentUtterancesController {

    private final AgentUtterances utterances;
    private final AgentAccounts accounts;
    private final AdminGuard admins;
    private final AdminAuditLog audit;

    public AgentUtterancesController(AgentUtterances utterances, AgentAccounts accounts, AdminGuard admins, AdminAuditLog audit) {
        this.utterances = utterances;
        this.accounts = accounts;
        this.admins = admins;
        this.audit = audit;
    }

    public record ClassifyRequest(String text, String myName) {
    }

    public record GenerateRequest(String intent, String speechStyle, Integer count, List<String> personaTags, String reason) {
    }

    public record ReviewRequest(String reason) {
    }

    public record BulkRequest(List<UUID> ids, String reason) {
    }

    public record ReplayRequest(UUID agentId, String text, String speaker, String activity, String speechStyle, Long seed, String reason) {
    }

    @PostMapping("/api/v1/agent/dialogue/classify")
    public Map<String, Object> classify(@CurrentPlayer PlayerPrincipal me, @RequestBody ClassifyRequest req) {
        if (!accounts.isAgent(me.playerId())) throw new ApiProblem(403, "NOT_AN_AGENT", "에이전트 계정만 쓸 수 있습니다.");
        return Map.of("intent", AgentUtterances.classify(req == null ? "" : req.text(), req == null ? null : req.myName()));
    }

    @PostMapping("/api/v1/agent/dialogue/select")
    public Map<String, Object> select(@CurrentPlayer PlayerPrincipal me, @RequestBody AgentUtterances.SelectRequest req) {
        return utterances.select(me.playerId(), req);
    }

    @PostMapping("/api/v1/agent/dialogue/small-talk")
    public Map<String, Object> smallTalk(@CurrentPlayer PlayerPrincipal me, @RequestBody(required = false) AgentUtterances.SmallTalkRequest req) {
        return utterances.smallTalk(me.playerId(), req);
    }

    /** 말로 한 약속을 서버 사회 계획에 잇기 (터미널 2 §11) */
    @PostMapping("/api/v1/agent/dialogue/promise")
    public Map<String, Object> promise(@CurrentPlayer PlayerPrincipal me, @RequestBody AgentUtterances.PromiseRequest req) {
        return utterances.linkPromise(me.playerId(), req);
    }

    @PostMapping("/api/v1/agent/dialogue/usage")
    public Map<String, Object> usage(@CurrentPlayer PlayerPrincipal me, @RequestBody AgentUtterances.UsageRequest req) {
        return utterances.recordAiLine(me.playerId(), req);
    }

    @GetMapping("/api/v1/admin/agent-utterances")
    public Map<String, Object> list(@CurrentPlayer PlayerPrincipal me, @RequestParam(required = false) String intent,
            @RequestParam(required = false) String style, @RequestParam(required = false) String status, @RequestParam(required = false) String q,
            @RequestParam(defaultValue = "200") int limit) {
        admins.require(me.accountId());
        return utterances.list(blank(intent), blank(style), blank(status), blank(q), limit);
    }

    @AdminWrite("AGENT_UTTERANCE_CREATE")
    @PostMapping("/api/v1/admin/agent-utterances")
    public Map<String, Object> create(@CurrentPlayer PlayerPrincipal me, @RequestBody AgentUtterances.TemplateRequest req) {
        admins.require(me.accountId());
        String reason = reason(req == null ? null : req.reason());
        Map<String, Object> r = utterances.create(req, "admin", null, false);
        audit.record(me.playerId(), "AGENT_UTTERANCE_CREATE", "AGENT_UTTERANCE", r.get("id"), reason, r);
        return r;
    }

    @AdminWrite("AGENT_UTTERANCE_UPDATE")
    @PutMapping("/api/v1/admin/agent-utterances/{id}")
    public Map<String, Object> update(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id, @RequestBody AgentUtterances.TemplateRequest req) {
        admins.require(me.accountId());
        String reason = reason(req == null ? null : req.reason());
        Map<String, Object> r = utterances.update(id, req);
        audit.record(me.playerId(), "AGENT_UTTERANCE_UPDATE", "AGENT_UTTERANCE", id, reason, r);
        return r;
    }

    @AdminWrite("AGENT_UTTERANCE_APPROVE")
    @PostMapping("/api/v1/admin/agent-utterances/{id}/approve")
    public Map<String, Object> approve(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id, @RequestBody ReviewRequest req) {
        admins.require(me.accountId());
        String reason = reason(req == null ? null : req.reason());
        Map<String, Object> r = utterances.review(id, true, reason);
        audit.record(me.playerId(), "AGENT_UTTERANCE_APPROVE", "AGENT_UTTERANCE", id, reason, r);
        return r;
    }

    @AdminWrite("AGENT_UTTERANCE_DISABLE")
    @PostMapping("/api/v1/admin/agent-utterances/{id}/disable")
    public Map<String, Object> disable(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id, @RequestBody ReviewRequest req) {
        admins.require(me.accountId());
        String reason = reason(req == null ? null : req.reason());
        Map<String, Object> r = utterances.review(id, false, reason);
        audit.record(me.playerId(), "AGENT_UTTERANCE_DISABLE", "AGENT_UTTERANCE", id, reason, r);
        return r;
    }

    @AdminWrite("AGENT_UTTERANCE_APPROVE")
    @PostMapping("/api/v1/admin/agent-utterances/approve-bulk")
    public Map<String, Object> bulk(@CurrentPlayer PlayerPrincipal me, @RequestBody BulkRequest req) {
        admins.require(me.accountId());
        String reason = reason(req == null ? null : req.reason());
        Map<String, Object> r = utterances.bulkApprove(req.ids());
        audit.record(me.playerId(), "AGENT_UTTERANCE_APPROVE", "AGENT_UTTERANCE", null, reason, r);
        return r;
    }

    @AdminWrite("AGENT_UTTERANCE_GENERATE")
    @PostMapping("/api/v1/admin/agent-utterances/generate")
    public Map<String, Object> generate(@CurrentPlayer PlayerPrincipal me, @RequestBody GenerateRequest req) {
        admins.require(me.accountId());
        String reason = reason(req == null ? null : req.reason());
        Map<String, Object> r = utterances.enqueue(me.playerId(), req.intent(), req.speechStyle(), req.count() == null ? 10 : req.count(), req.personaTags());
        audit.record(me.playerId(), "AGENT_UTTERANCE_GENERATE", "AGENT_UTTERANCE_BATCH", r.get("id"), reason, r);
        return r;
    }

    @GetMapping("/api/v1/admin/agent-utterances/metrics")
    public Map<String, Object> metrics(@CurrentPlayer PlayerPrincipal me, @RequestParam(defaultValue = "24") int hours) {
        admins.require(me.accountId());
        return utterances.metrics(hours);
    }

    @GetMapping("/api/v1/admin/agents/{playerId}/replies")
    public Map<String, Object> replies(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID playerId) {
        admins.require(me.accountId());
        return utterances.recentReplies(playerId);
    }

    /** 같은 입력으로 선택을 재현한다 (기록 안 함). 감사에는 남긴다 */
    @AdminWrite("AGENT_UTTERANCE_REPLAY")
    @PostMapping("/api/v1/admin/agent-utterances/replay")
    public Map<String, Object> replay(@CurrentPlayer PlayerPrincipal me, @RequestBody ReplayRequest req) {
        admins.require(me.accountId());
        if (req == null || req.agentId() == null) throw new ApiProblem(400, "INVALID_REPLAY", "에이전트가 필요합니다.");
        Map<String, Object> r = utterances.select(req.agentId(), new AgentUtterances.SelectRequest(null, req.text(), req.speaker(), req.activity(), null, null,
                req.speechStyle(), List.of(), req.seed(), true));
        audit.record(me.playerId(), "AGENT_UTTERANCE_REPLAY", "PLAYER", req.agentId(), req.reason() == null ? "대사 선택 재현" : req.reason(), Map.of("intent", r.get("intent")));
        return r;
    }

    private static String blank(String s) {
        return s == null || s.isBlank() ? null : s;
    }

    private static String reason(String value) {
        String reason = value == null ? "" : value.strip();
        if (reason.length() < 2 || reason.length() > 500) throw new ApiProblem(400, "INVALID_REASON", "사유는 2~500자입니다.");
        return reason;
    }
}
