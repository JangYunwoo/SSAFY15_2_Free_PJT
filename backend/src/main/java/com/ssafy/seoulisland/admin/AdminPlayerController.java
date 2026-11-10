package com.ssafy.seoulisland.admin;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.BusinessOperations.Result;
import jakarta.servlet.http.HttpServletRequest;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 관리자 유저 조회 · 코인 조정 · 감사 로그 (ADMIN · ACTIVE 만, 쓰기는 CSRF).
 *
 * <pre>
 * GET  /api/v1/admin/online                         지금 섬에 접속한 사람 (섬 메모리 · 손님 포함) {count, max, players}
 * GET  /api/v1/admin/players?q=&filter=&sort=&offset=  목록 (50명씩, 기본 ACTIVE, filter online|new|beta|admin|suspended|deleted|all,
 *                                                     sort recent|oldest|coin|seen). q 는 닉네임 일부 · 로그인 id(GitLab id) · 플레이어 id · 섬 공개 번호
 * GET  /api/v1/admin/players/{id}                   유저 한 화면 (지금 · 기본 · 지갑 · 활동 · 신고 · 자산, 로그인 id 는 가림)
 * POST /api/v1/admin/players/{id}/identity          가린 로그인 id 보기 (감사 로그에 남음)
 * POST /api/v1/admin/players/{id}/coin-adjustments  코인 지급 · 회수 (Idempotency-Key 필수)
 * POST /api/v1/admin/players/{id}/mail              우편 {title, body, coin?, reason} (Idempotency-Key 필수, 첨부는 코인 조정과 같은 한도)
 * POST /api/v1/admin/players/{id}/kick              지금 섬에서 내보내기 {reason, message?} (Idempotency-Key 필수, 섬에 없으면 200 changed:false)
 * POST /api/v1/admin/players/{id}/nickname-reset    닉네임 초기화 {reason, message?} (Idempotency-Key 필수, 메일 알림 · 다시 로그인)
 * POST /api/v1/admin/players/{id}/password-reset    비밀번호 초기화 {reason, message?} (Idempotency-Key 필수, test1234 · 메일 알림 · 다시 로그인)
 * PATCH /api/v1/admin/players/{id}/nickname         지정 닉네임으로 변경 {nickname, reason, message?}
 * POST /api/v1/admin/players/{id}/npc-nicknames-reset  주민 별명 모두 지우기 {reason}
 * PUT  /api/v1/admin/players/{id}/beta-tester      베타 테스터 켜기 · 끄기 {betaTester, reason} (QA 신고 보상 대상)
 * PUT  /api/v1/admin/players/{id}/title            이름표 칭호 지정 {title, color, colorTarget, effect(NONE|SHINE), reason}
 * DELETE /api/v1/admin/players/{id}/title          관리자 지정 칭호 해제 {reason}
 * GET  /api/v1/admin/main-story/funnel?days=30&segment=all  메인 스토리 이탈 퍼널 (최근 days 일 시작자, 관리자 제외 · new/existing 구분)
 * GET  /api/v1/admin/economy/income?days=14       콘텐츠별 수입원 표 + 실제 시간당 순수입 p50 · p90 (중앙값 2배 초과 표시)
 * POST /api/v1/admin/players/{id}/main-story/restart 차수 재시작 {chapter, reason} (Idempotency-Key 필수)
 * PUT  /api/v1/admin/players/{id}/main-story/status 메인 미션 켜기 · 끄기 {active, reason} (ACTIVE ↔ PAUSED, 같은 값이면 changed:false)
 * GET  /api/v1/admin/players/{id}/main-story/inspect 지금 막 · 단계 · 막힌 이유 · 증빙 원장 · 예상 다음 행동
 * POST /api/v1/admin/players/{id}/main-story/move   단계 재시작 · 이동 {chapter+step | act, reason} (보상 없음 · 감사 로그 · 같은 자리면 그대로)
 * GET  /api/v1/admin/main-story/flags              막별 신규 진입 스위치 상태
 * GET  /api/v1/admin/audit?targetType&targetId&adminId&admin&target&action&from&to&limit&offset  {actions, hasMore}
 * GET  /api/v1/admin/audit/actions                  감사 로그 행동 종류 목록
 * </pre>
 */
@RestController
public class AdminPlayerController {

    private final AdminGuard admins;
    private final AdminPlayerService players;
    private final AdminActionService actions;
    private final AdminMainStoryService mainStory;
    private final AdminIncomeService income;
    private final AdminStoryOpsService storyOps;
    private final AdminIdempotency once;

    public AdminPlayerController(AdminGuard admins, AdminPlayerService players, AdminActionService actions,
                                 AdminMainStoryService mainStory, AdminIncomeService income, AdminStoryOpsService storyOps,
                                 AdminIdempotency once) {
        this.admins = admins;
        this.once = once;
        this.storyOps = storyOps;
        this.players = players;
        this.actions = actions;
        this.mainStory = mainStory;
        this.income = income;
    }

    @GetMapping("/api/v1/admin/players")
    public Map<String, Object> search(@CurrentPlayer PlayerPrincipal me, @RequestParam(required = false) String q,
                                      @RequestParam(required = false) String filter, @RequestParam(required = false) String sort,
                                      @RequestParam(defaultValue = "0") int offset, @RequestParam(required = false) String type) {
        admins.require(me.accountId());
        return players.search(q, type, filter, sort, offset);
    }

    @GetMapping("/api/v1/admin/online")
    public Map<String, Object> online(@CurrentPlayer PlayerPrincipal me) {
        admins.require(me.accountId());
        return players.online();
    }

    @GetMapping("/api/v1/admin/players/{id}")
    public Map<String, Object> detail(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id) {
        admins.require(me.accountId());
        return players.detail(id);
    }

    @GetMapping("/api/v1/admin/main-story/funnel")
    public Map<String, Object> mainStoryFunnel(@CurrentPlayer PlayerPrincipal me,
                                               @RequestParam(defaultValue = "30") int days,
                                               @RequestParam(defaultValue = "all") String segment) {
        admins.require(me.accountId());
        return mainStory.funnel(days, segment);
    }

    @GetMapping("/api/v1/admin/economy/income")
    public Map<String, Object> economyIncome(@CurrentPlayer PlayerPrincipal me, @RequestParam(defaultValue = "14") int days) {
        admins.require(me.accountId());
        return income.income(days);
    }

    @AdminWrite("MAIN_STORY_RESTART")
    @PostMapping("/api/v1/admin/players/{id}/main-story/restart")
    public ResponseEntity<?> restartMainStory(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
                                              @RequestBody(required = false) AdminMainStoryService.RestartRequest body,
                                              @RequestHeader(value = "Idempotency-Key", required = false) String key,
                                              HttpServletRequest request) {
        admins.require(me.accountId());
        return once.once(me.playerId(), "ADMIN_MAIN_STORY_RESTART", key, AdminIdempotency.request(id, body), 200,
                () -> mainStory.restart(me.playerId(), id, body, request.getRemoteAddr()));
    }

    @GetMapping("/api/v1/admin/players/{id}/main-story/inspect")
    public Map<String, Object> inspectMainStory(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id) {
        admins.require(me.accountId());
        return storyOps.inspect(id);
    }

    @AdminWrite("MAIN_STORY_MOVE")
    @PostMapping("/api/v1/admin/players/{id}/main-story/move")
    public Map<String, Object> moveMainStory(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
                                             @RequestBody(required = false) AdminStoryOpsService.MoveRequest body,
                                             HttpServletRequest request) {
        admins.require(me.accountId());
        return storyOps.move(me.playerId(), id, body, request.getRemoteAddr());
    }

    @GetMapping("/api/v1/admin/main-story/flags")
    public Map<String, Object> mainStoryFlags(@CurrentPlayer PlayerPrincipal me) {
        admins.require(me.accountId());
        return storyOps.flags();
    }

    @AdminWrite("MAIN_STORY_STATUS")
    @PutMapping("/api/v1/admin/players/{id}/main-story/status")
    public Map<String, Object> setMainStoryStatus(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
                                                  @RequestBody(required = false) AdminMainStoryService.StatusRequest body,
                                                  HttpServletRequest request) {
        admins.require(me.accountId());
        return mainStory.setActive(me.playerId(), id, body, request.getRemoteAddr());
    }

    public record Reveal(String reason) {}

    @AdminWrite(value = "PII_REVEAL", read = true)
    @PostMapping("/api/v1/admin/players/{id}/identity")
    public Map<String, Object> identity(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
                                        @RequestBody(required = false) Reveal body, HttpServletRequest request) {
        admins.require(me.accountId());
        return players.revealIdentity(me.playerId(), id, body == null ? null : body.reason(), request.getRemoteAddr());
    }

    @AdminWrite("COIN_ADJUST")
    @PostMapping("/api/v1/admin/players/{id}/coin-adjustments")
    public ResponseEntity<?> adjust(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
                                    @RequestBody AdminPlayerService.Adjust body,
                                    @RequestHeader(value = "Idempotency-Key", required = false) String key,
                                    HttpServletRequest request) {
        admins.require(me.accountId());
        Result r = players.adjust(me.playerId(), id, body, AdminIdempotency.requireKey(key), request.getRemoteAddr());
        return ResponseEntity.status(r.status()).body(r.body());
    }

    @AdminWrite("MAIL_SEND")
    @PostMapping("/api/v1/admin/players/{id}/mail")
    public ResponseEntity<?> mail(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
                                  @RequestBody(required = false) AdminActionService.Mail body,
                                  @RequestHeader(value = "Idempotency-Key", required = false) String key,
                                  HttpServletRequest request) {
        admins.require(me.accountId());
        Result r = actions.mail(me.playerId(), id, body, AdminIdempotency.requireKey(key), request.getRemoteAddr());
        return ResponseEntity.status(r.status()).body(r.body());
    }

    @AdminWrite("PLAYER_KICK")
    @PostMapping("/api/v1/admin/players/{id}/kick")
    public ResponseEntity<?> kick(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
                                  @RequestBody(required = false) AdminActionService.Reason body,
                                  @RequestHeader(value = "Idempotency-Key", required = false) String key,
                                  HttpServletRequest request) {
        admins.require(me.accountId());
        return once.once(me.playerId(), "ADMIN_KICK", key, AdminIdempotency.request(id, body), 200,
                () -> actions.kick(me.playerId(), id, body, request.getRemoteAddr()));
    }

    @AdminWrite("NICKNAME_RESET")
    @PostMapping("/api/v1/admin/players/{id}/nickname-reset")
    public ResponseEntity<?> resetNickname(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
                                           @RequestBody(required = false) AdminActionService.Reason body,
                                           @RequestHeader(value = "Idempotency-Key", required = false) String key,
                                           HttpServletRequest request) {
        admins.require(me.accountId());
        return once.once(me.playerId(), "ADMIN_NICKNAME_RESET", key, AdminIdempotency.request(id, body), 200,
                () -> actions.resetNickname(me.playerId(), id, body, request.getRemoteAddr()));
    }

    @AdminWrite("PASSWORD_RESET")
    @PostMapping("/api/v1/admin/players/{id}/password-reset")
    public ResponseEntity<?> resetPassword(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
                                           @RequestBody(required = false) AdminActionService.Reason body,
                                           @RequestHeader(value = "Idempotency-Key", required = false) String key,
                                           HttpServletRequest request) {
        admins.require(me.accountId());
        return once.once(me.playerId(), "ADMIN_PASSWORD_RESET", key, AdminIdempotency.request(id, body), 200,
                () -> actions.resetPassword(me.playerId(), id, body, request.getRemoteAddr()));
    }

    @AdminWrite("ADMIN_NICKNAME_CHANGE")
    @PatchMapping("/api/v1/admin/players/{id}/nickname")
    public Map<String, Object> renameNickname(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
                                              @RequestBody(required = false) AdminActionService.RenameNickname body,
                                              HttpServletRequest request) {
        admins.require(me.accountId());
        return actions.renameNickname(me.playerId(), id, body, request.getRemoteAddr());
    }

    @AdminWrite("NPC_NICKNAMES_RESET")
    @PostMapping("/api/v1/admin/players/{id}/npc-nicknames-reset")
    public Map<String, Object> resetNpcNicknames(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
                                                 @RequestBody(required = false) AdminActionService.Reason body,
                                                 HttpServletRequest request) {
        admins.require(me.accountId());
        return actions.resetNpcNicknames(me.playerId(), id, body, request.getRemoteAddr());
    }

    @AdminWrite("BETA_TESTER_SET")
    @PutMapping("/api/v1/admin/players/{id}/beta-tester")
    public Map<String, Object> betaTester(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
                                          @RequestBody(required = false) AdminActionService.BetaTester body,
                                          HttpServletRequest request) {
        admins.require(me.accountId());
        return actions.setBetaTester(me.playerId(), id, body, request.getRemoteAddr());
    }

    @AdminWrite("F1_VEHICLE_SET")
    @PutMapping("/api/v1/admin/players/{id}/f1")
    public Map<String, Object> f1(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
                                  @RequestBody(required = false) AdminActionService.F1Vehicle body,
                                  HttpServletRequest request) {
        admins.require(me.accountId());
        return actions.setF1(me.playerId(), id, body, request.getRemoteAddr());
    }

    @AdminWrite("PLAYER_TITLE_SET")
    @PutMapping("/api/v1/admin/players/{id}/title")
    public Map<String, Object> setTitle(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
                                        @RequestBody(required = false) AdminPlayerService.SetTitle body,
                                        HttpServletRequest request) {
        admins.require(me.accountId());
        return players.setTitle(me.playerId(), id, body, request.getRemoteAddr());
    }

    @AdminWrite("PLAYER_TITLE_REMOVE")
    @DeleteMapping("/api/v1/admin/players/{id}/title")
    public Map<String, Object> removeTitle(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
                                           @RequestBody(required = false) AdminPlayerService.RemoveTitle body,
                                           HttpServletRequest request) {
        admins.require(me.accountId());
        return players.removeTitle(me.playerId(), id, body, request.getRemoteAddr());
    }

    @GetMapping("/api/v1/admin/audit")
    public Map<String, Object> audit(@CurrentPlayer PlayerPrincipal me,
                                     @RequestParam(required = false) String targetType,
                                     @RequestParam(required = false) String targetId,
                                     @RequestParam(required = false) UUID adminId,
                                     @RequestParam(required = false) String admin,
                                     @RequestParam(required = false) String target,
                                     @RequestParam(required = false) String action,
                                     @RequestParam(required = false) LocalDate from,
                                     @RequestParam(required = false) LocalDate to,
                                     @RequestParam(defaultValue = "50") int limit,
                                     @RequestParam(defaultValue = "0") int offset) {
        admins.require(me.accountId());
        int size = Math.max(1, Math.min(limit, 500));
        // 한 줄 더 읽어 다음 장이 있는지 안다 ([더 보기])
        List<Map<String, Object>> rows = players.auditLog(new AdminPlayerService.AuditFilter(
                targetType, targetId, adminId, admin, target, action, from, to, size + 1, offset));
        boolean more = rows.size() > size;
        return Map.of("actions", more ? rows.subList(0, size) : rows, "hasMore", more);
    }

    @GetMapping("/api/v1/admin/audit/actions")
    public Map<String, Object> auditActions(@CurrentPlayer PlayerPrincipal me) {
        admins.require(me.accountId());
        return Map.of("actions", players.auditActions());
    }
}
