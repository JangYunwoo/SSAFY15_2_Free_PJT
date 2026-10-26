package com.ssafy.seoulisland.admin.feedback;

import com.ssafy.seoulisland.admin.AdminAuditLog;
import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import jakarta.servlet.http.HttpServletRequest;
import java.time.ZonedDateTime;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 관리자 QA 보드 · 체크리스트 (ADMIN · ACTIVE 만, 쓰기는 CSRF).
 *
 * <pre>
 * GET   /api/v1/admin/tickets?status&category&priority&assignee   목록 (+ 상태별 수). priority · assignee 는 none · me 도 됨
 * GET   /api/v1/admin/tickets/assignees                           담당으로 고를 관리자
 * GET   /api/v1/admin/tickets/{id}                                상세 (스크린샷 5분 URL · 자동 첨부 · 메모 · 중복)
 * PATCH /api/v1/admin/tickets/{id}     {status?, priority?, assignee?, duplicateOf?, reason?}
 * POST  /api/v1/admin/tickets/{id}/notes {isPublic, body}          공개 답장은 폰 메일 TICKET_REPLY
 * POST  /api/v1/admin/tickets/{id}/auto-fix {instruction}         자동 작업에 맡김 (GitLab 이슈 auto-fix 라벨 + 지시 댓글)
 * GET   /api/v1/admin/qa-checklist?release=                       배포 버전별 결과 (항목은 docs/qa/checklist.json)
 * PUT   /api/v1/admin/qa-checklist/{release}/items/{item}  {status: PASS|FAIL|SKIP, memo?}
 * POST  /api/v1/admin/qa-checklist/{release}/items/{item}/ticket {title?, body?, memo?, priority?}  실패 → 티켓
 * GET   /api/v1/admin/qa-todo                                     지금 기준 qatodo.md 미리 보기 (+ GitLab 켜짐 · 브랜치)
 * POST  /api/v1/admin/qa-todo/run                                 오늘 것을 다시 만들고 커밋 (감사 로그 QA_TODO_RUN)
 * </pre>
 */
@RestController
public class TicketAdminController {

    private final AdminGuard admins;
    private final TicketAdminService tickets;
    private final QaTodoReport todo;
    private final QaGitLabProperties gitlab;
    private final AdminAuditLog audit;
    private final QaAutoFixService autoFix;

    public TicketAdminController(AdminGuard admins, TicketAdminService tickets, QaTodoReport todo, QaGitLabProperties gitlab,
                                 AdminAuditLog audit, QaAutoFixService autoFix) {
        this.admins = admins;
        this.tickets = tickets;
        this.todo = todo;
        this.gitlab = gitlab;
        this.audit = audit;
        this.autoFix = autoFix;
    }

    @GetMapping("/api/v1/admin/qa-todo")
    public Map<String, Object> qaTodo(@CurrentPlayer PlayerPrincipal me) {
        admins.require(me.accountId());
        Map<String, Object> r = new LinkedHashMap<>();
        r.put("markdown", todo.build(ZonedDateTime.now(QaTodoReport.SEOUL)));
        r.put("gitlabEnabled", gitlab.enabled());
        r.put("branch", gitlab.todoBranch());
        r.put("path", QaTodoReport.PATH);
        return r;
    }

    @PostMapping("/api/v1/admin/qa-todo/run")
    public Map<String, Object> qaTodoRun(@CurrentPlayer PlayerPrincipal me, HttpServletRequest request) {
        admins.require(me.accountId());
        Map<String, Object> r = todo.run(true);
        audit.record(new AdminAuditLog.Entry(me.playerId(), "QA_TODO_RUN", "QA_TODO", String.valueOf(r.get("day")), "qatodo 다시 만들기",
                Map.of("committed", r.get("committed")), null, request.getRemoteAddr()));
        return r;
    }

    @GetMapping("/api/v1/admin/tickets")
    public Map<String, Object> list(@CurrentPlayer PlayerPrincipal me,
                                    @RequestParam(required = false) String status,
                                    @RequestParam(required = false) String category,
                                    @RequestParam(required = false) String priority,
                                    @RequestParam(required = false) String assignee) {
        admins.require(me.accountId());
        return tickets.list(new TicketAdminService.Filter(status, category, priority, assignee, me.playerId()));
    }

    @GetMapping("/api/v1/admin/tickets/assignees")
    public Map<String, Object> assignees(@CurrentPlayer PlayerPrincipal me) {
        admins.require(me.accountId());
        return Map.of("admins", tickets.assignees());
    }

    @GetMapping("/api/v1/admin/tickets/{id}")
    public Map<String, Object> detail(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id) {
        admins.require(me.accountId());
        return tickets.detail(id);
    }

    @PatchMapping("/api/v1/admin/tickets/{id}")
    public Map<String, Object> update(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
                                      @RequestBody(required = false) TicketAdminService.Patch body, HttpServletRequest request) {
        admins.require(me.accountId());
        return tickets.update(me.playerId(), id, body, request.getRemoteAddr());
    }

    @PostMapping("/api/v1/admin/tickets/{id}/notes")
    public Map<String, Object> note(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
                                    @RequestBody(required = false) TicketAdminService.Note body, HttpServletRequest request) {
        admins.require(me.accountId());
        return tickets.note(me.playerId(), id, body, request.getRemoteAddr());
    }

    @PostMapping("/api/v1/admin/tickets/{id}/auto-fix")
    public Map<String, Object> autoFix(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
                                       @RequestBody(required = false) QaAutoFixService.Request body, HttpServletRequest request) {
        admins.require(me.accountId());
        return autoFix.assign(me.playerId(), id, body, request.getRemoteAddr());
    }

    @GetMapping("/api/v1/admin/qa-checklist")
    public Map<String, Object> checklist(@CurrentPlayer PlayerPrincipal me, @RequestParam(required = false) String release) {
        admins.require(me.accountId());
        return tickets.checklist(release);
    }

    @PutMapping("/api/v1/admin/qa-checklist/{release}/items/{item}")
    public Map<String, Object> mark(@CurrentPlayer PlayerPrincipal me, @PathVariable String release, @PathVariable String item,
                                    @RequestBody(required = false) TicketAdminService.Mark body) {
        admins.require(me.accountId());
        return tickets.mark(me.playerId(), release, item, body);
    }

    @PostMapping("/api/v1/admin/qa-checklist/{release}/items/{item}/ticket")
    public Map<String, Object> failToTicket(@CurrentPlayer PlayerPrincipal me, @PathVariable String release,
                                            @PathVariable String item,
                                            @RequestBody(required = false) TicketAdminService.FailTicket body,
                                            HttpServletRequest request) {
        admins.require(me.accountId());
        return tickets.failToTicket(me.playerId(), release, item, body, request.getRemoteAddr());
    }
}
