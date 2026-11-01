package com.ssafy.seoulisland.admin;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import java.util.UUID;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/**
 * 스토리 검토 모드 (2번작업 추가 1장).
 *
 * <pre>
 * GET  /api/v1/admin/players/{id}/main-story/review-mode  켜짐 여부 · 켠 관리자 · 시각 · 사유 · 켤 수 있는 계정인가
 * PUT  /api/v1/admin/players/{id}/main-story/review-mode  켜기 · 끄기 {enabled, reason} (관리자 · 베타 테스터 계정만 켬 · 감사 로그)
 * GET  /api/v1/me/main-story/review-mode                  내 계정 검토 모드 · 지금 자리 · 이전/다음 가능 여부
 * POST /api/v1/me/main-story/review-step                  {direction: next|prev, from?} 한 칸 이동 (꺼짐 403 · 본편 완료 409 · 보상 없음)
 * </pre>
 */
@RestController
public class StoryReviewController {
    private final AdminGuard admins;
    private final StoryReviewService review;

    public StoryReviewController(AdminGuard admins, StoryReviewService review) {
        this.admins = admins;
        this.review = review;
    }

    @GetMapping("/api/v1/admin/players/{id}/main-story/review-mode")
    public Map<String, Object> state(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id) {
        admins.require(me.accountId());
        return review.state(id);
    }

    @AdminWrite("MAIN_STORY_REVIEW_MODE")
    @PutMapping("/api/v1/admin/players/{id}/main-story/review-mode")
    public Map<String, Object> set(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
                                   @RequestBody(required = false) StoryReviewService.Toggle body, HttpServletRequest request) {
        admins.require(me.accountId());
        return review.set(me.playerId(), id, body, request.getRemoteAddr());
    }

    @GetMapping("/api/v1/me/main-story/review-mode")
    public Map<String, Object> mine(@CurrentPlayer PlayerPrincipal me) {
        return review.mine(me.playerId());
    }

    @PostMapping("/api/v1/me/main-story/review-step")
    public Map<String, Object> step(@CurrentPlayer PlayerPrincipal me,
                                    @RequestBody(required = false) StoryReviewService.StepRequest body, HttpServletRequest request) {
        return review.step(me.playerId(), body, request.getRemoteAddr());
    }
}
