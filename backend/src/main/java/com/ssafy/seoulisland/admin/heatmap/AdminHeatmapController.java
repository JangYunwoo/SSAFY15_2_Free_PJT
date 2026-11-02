package com.ssafy.seoulisland.admin.heatmap;

import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 관리자 섬 지도 (사람들이 많이 머문 곳).
 *
 * <pre>
 * GET /api/v1/admin/heatmap?days=7   최근 days(1~30) 일 위치 표본을 칸으로 묶은 개수 {days, cell, intervalSeconds, samples, cells}
 * </pre>
 * 어느 섬(서울 · 강원 · 농장섬)인지는 화면이 좌표로 가른다 (게임과 같은 섬 범위 상수).
 */
@RestController
public class AdminHeatmapController {

    private final AdminGuard admins;
    private final PositionSampler sampler;

    public AdminHeatmapController(AdminGuard admins, PositionSampler sampler) {
        this.admins = admins;
        this.sampler = sampler;
    }

    @GetMapping("/api/v1/admin/heatmap")
    public Map<String, Object> heatmap(@CurrentPlayer PlayerPrincipal me, @RequestParam(defaultValue = "7") int days) {
        admins.require(me.accountId());
        if (days < 1 || days > PositionSampler.MAX_DAYS) {
            throw new ApiProblem(400, "INVALID_DAYS", "기간은 1~30일로 입력해 주세요.");
        }
        return sampler.heatmap(days);
    }
}
