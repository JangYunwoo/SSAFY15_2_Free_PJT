package com.ssafy.seoulisland.economy;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/** GET /api/v1/me/net-worth — 내 순자산 (현금 · 집 · 차 · 추가 자산 − 대출). 5막 순자산 조건의 원본 계산. */
@RestController
public class NetWorthController {
    private final NetWorthService netWorth;

    public NetWorthController(NetWorthService netWorth) {
        this.netWorth = netWorth;
    }

    @GetMapping("/api/v1/me/net-worth")
    public NetWorthService.NetWorth mine(@CurrentPlayer PlayerPrincipal me) {
        return netWorth.of(me.playerId());
    }
}
