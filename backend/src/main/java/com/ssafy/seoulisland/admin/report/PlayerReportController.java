package com.ssafy.seoulisland.admin.report;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * 🚨 주민 신고 (회원만). 기존 디자인 신고 {@code POST /api/v1/reports} 와 다른 경로 (admin-console eng review E4).
 *
 * <pre>
 * POST /api/v1/player-reports  {targetPublicId | targetPlayerId, reason: ABUSE|SPAM|SCAM|INAPPROPRIATE|OTHER, note?, messageAt?}
 *      → 201 {id, merged}. 시간당 10건(429) · 자기 자신 409 · 10분 안 같은 사람은 합침. 증거는 서버가 붙인다
 * </pre>
 */
@RestController
public class PlayerReportController {

    private final PlayerReportService reports;

    public PlayerReportController(PlayerReportService reports) {
        this.reports = reports;
    }

    @PostMapping("/api/v1/player-reports")
    @ResponseStatus(HttpStatus.CREATED)
    public Map<String, Object> submit(@CurrentPlayer PlayerPrincipal me,
                                      @RequestBody(required = false) PlayerReportService.Submit body) {
        return reports.submit(me.playerId(), body);
    }
}
