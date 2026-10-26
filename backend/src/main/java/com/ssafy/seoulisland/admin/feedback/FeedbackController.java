package com.ssafy.seoulisland.admin.feedback;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * 🐞 버그 · 의견 보내기 (회원만).
 *
 * <pre>
 * POST /api/v1/feedback/screenshots  {contentType, sizeBytes}  → 201 스크린샷 업로드 URL (10분 안에 티켓에 붙이기)
 * POST /api/v1/feedback              {category, title, body, context, screenshotId?} → 201 (시간당 5건, 넘으면 429)
 * GET  /api/v1/me/feedback           내 문의와 공개 답장
 * </pre>
 */
@RestController
public class FeedbackController {

    private final FeedbackService feedback;

    public FeedbackController(FeedbackService feedback) {
        this.feedback = feedback;
    }

    @PostMapping("/api/v1/feedback/screenshots")
    @ResponseStatus(HttpStatus.CREATED)
    public Map<String, Object> screenshot(@CurrentPlayer PlayerPrincipal me,
                                          @RequestBody(required = false) FeedbackService.ShotRequest body) {
        return feedback.presignScreenshot(me.playerId(), body);
    }

    @PostMapping("/api/v1/feedback")
    @ResponseStatus(HttpStatus.CREATED)
    public Map<String, Object> submit(@CurrentPlayer PlayerPrincipal me,
                                      @RequestBody(required = false) FeedbackService.Submit body) {
        return feedback.submit(me.playerId(), body);
    }

    @GetMapping("/api/v1/me/feedback")
    public Map<String, Object> mine(@CurrentPlayer PlayerPrincipal me) {
        return feedback.mine(me.playerId());
    }
}
