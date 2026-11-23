package com.ssafy.seoulisland.admin.content;

import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.admin.AdminWrite;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import java.util.UUID;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** 관리자 텃밭 소유자 변경. 작물·확장 상태는 텃밭과 함께 새 주인에게 간다. */
@RestController
public class AdminFarmTransferController {
    private final AdminGuard admins;
    private final AdminFarmTransferService farms;

    public AdminFarmTransferController(AdminGuard admins, AdminFarmTransferService farms) {
        this.admins = admins;
        this.farms = farms;
    }

    @GetMapping("/api/v1/admin/farm-lots")
    public Map<String, Object> list(@CurrentPlayer PlayerPrincipal me, @RequestParam(required = false) String q) {
        admins.require(me.accountId());
        return Map.of("farms", farms.list(q));
    }

    @AdminWrite("FARM_OWNER_TRANSFER")
    @PostMapping("/api/v1/admin/farm-lots/{assetId}/transfer")
    public Map<String, Object> transfer(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID assetId,
                                        @RequestBody AdminFarmTransferService.Transfer body, HttpServletRequest request) {
        admins.require(me.accountId());
        return farms.transfer(me.playerId(), assetId, body, request.getRemoteAddr());
    }
}
