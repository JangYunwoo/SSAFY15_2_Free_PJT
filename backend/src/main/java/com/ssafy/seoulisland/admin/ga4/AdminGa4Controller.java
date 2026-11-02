package com.ssafy.seoulisland.admin.ga4;

import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 관리자: 구글 애널리틱스(GA4) 숫자를 관리자 화면에서 바로 보기.
 *
 * <pre>
 * GET /api/v1/admin/ga4/summary?days=7   최근 days(1~90) 일 날짜별 방문 · 신규 · 다시 온 사람 · 세션 · 체류 {enabled, days, totals}
 *                                        연결 안 됨 → {enabled:false, message}, 구글 쪽 실패 → 502 GA4_UNAVAILABLE
 * </pre>
 */
@RestController
public class AdminGa4Controller {

    private final AdminGuard admins;
    private final Ga4Service ga4;

    public AdminGa4Controller(AdminGuard admins, Ga4Service ga4) {
        this.admins = admins;
        this.ga4 = ga4;
    }

    @GetMapping("/api/v1/admin/ga4/summary")
    public Map<String, Object> summary(@CurrentPlayer PlayerPrincipal me, @RequestParam(defaultValue = "7") int days) {
        admins.require(me.accountId());
        if (days < 1 || days > 90) {
            throw new ApiProblem(400, "INVALID_DAYS", "기간은 1~90일로 입력해 주세요.");
        }
        try {
            return ga4.summary(days);
        } catch (Ga4Service.Ga4Exception e) {
            throw new ApiProblem(502, "GA4_UNAVAILABLE", e.getMessage());
        }
    }
}
