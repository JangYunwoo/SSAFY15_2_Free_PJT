package com.ssafy.seoulisland.ops;

import java.util.Map;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/**
 * 운영 상태 한 화면 (9번 2-e). 관리자만. 읽기만 (감사 · CSRF 불필요).
 *
 * <pre>
 * GET /api/v1/admin/ops/overview → { status: ok|warn|critical, generatedAt, warnings:[{level, code, node, message, value}],
 *     nodes:[{url, ok, status, color, roles, draining, rooms, games, capacity, error, metrics:{…OpsMetrics.FIELDS}, levels:{cpu, heap, …}}],
 *     maintenance:{active, …}, featureSwitchesOff:[{code, description, message}], npc, battle:{rooms, players, adminTab}, islandOnline, thresholds }
 * </pre>
 * 쿼리 · 본문 값은 받지 않는다 — 묻는 노드는 설정 {@code app.roles-peers} 뿐.
 */
@RestController
public class OpsOverviewController {

    private final AdminGuard admins;
    private final OpsOverviewService overview;

    public OpsOverviewController(AdminGuard admins, OpsOverviewService overview) {
        this.admins = admins;
        this.overview = overview;
    }

    @GetMapping("/api/v1/admin/ops/overview")
    public Map<String, Object> overview(@CurrentPlayer PlayerPrincipal me) {
        admins.require(me.accountId(), "관리자만 볼 수 있습니다.");
        return overview.overview();
    }
}
