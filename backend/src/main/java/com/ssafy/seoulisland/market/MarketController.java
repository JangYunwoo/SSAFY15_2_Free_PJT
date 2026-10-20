package com.ssafy.seoulisland.market;

import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.market.MarketDtos.CreateListingRequest;
import com.ssafy.seoulisland.market.MarketDtos.EarningsResponse;
import com.ssafy.seoulisland.market.MarketDtos.ListingListResponse;
import com.ssafy.seoulisland.market.MarketDtos.ListingView;
import com.ssafy.seoulisland.market.MarketDtos.PurchaseResponse;

/**
 * 창작 장터.
 *
 * <pre>
 * GET  /api/v1/market/listings                 (로그인 없이도 됨) -> 200 { listings: [...] }
 * POST /api/v1/market/listings                 -> 201 작품
 * POST /api/v1/market/listings/{id}/purchase   -> 200 { listing, coinBalance, fee, net }
 * POST /api/v1/market/listings/{id}/stop       -> 200 작품   (작가만)
 * GET  /api/v1/market/earnings                 -> 200 { sales, count, gross, commission, net }
 * </pre>
 *
 * <p>목록만 {@link com.ssafy.seoulisland.identity.auth.SecurityConfig} 에서 열어 둔다. 타이틀 화면처럼
 * 로그인 전에도 장터를 구경할 수 있게 하려는 것이다. 로그인했으면 내 작품·산 작품 표시가 붙는다.
 */
@RestController
@RequestMapping("/api/v1/market")
public class MarketController {

    private final MarketService market;

    public MarketController(MarketService market) {
        this.market = market;
    }

    @GetMapping("/listings")
    public ListingListResponse list() {
        return new ListingListResponse(market.list(currentPlayerIdOrNull()));
    }

    @PostMapping("/listings")
    public ResponseEntity<ListingView> create(@CurrentPlayer PlayerPrincipal me,
            @RequestBody CreateListingRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(market.create(me.playerId(), request));
    }

    @PostMapping("/listings/{id}/purchase")
    public PurchaseResponse purchase(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id) {
        return market.purchase(me.playerId(), id);
    }

    @PostMapping("/listings/{id}/stop")
    public ListingView stop(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id) {
        return market.stop(me.playerId(), id);
    }

    @GetMapping("/earnings")
    public EarningsResponse earnings(@CurrentPlayer PlayerPrincipal me) {
        return market.earnings(me.playerId());
    }

    /**
     * 공개 경로라 {@link CurrentPlayer} 를 쓸 수 없다(익명이면 401 을 던진다).
     * 세션에 로그인 정보가 있으면 그 플레이어, 없으면 null.
     */
    private static UUID currentPlayerIdOrNull() {
        Authentication authentication = SecurityContextHolder.getContextHolderStrategy().getContext().getAuthentication();
        if (authentication == null || authentication instanceof AnonymousAuthenticationToken
                || !authentication.isAuthenticated()
                || !(authentication.getPrincipal() instanceof PlayerPrincipal principal)) {
            return null;
        }
        return principal.playerId();
    }
}
