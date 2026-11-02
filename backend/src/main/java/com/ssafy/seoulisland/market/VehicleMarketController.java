package com.ssafy.seoulisland.market;

import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations.Result;
import jakarta.validation.Valid;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import static com.ssafy.seoulisland.market.MarketDtos.*;

/**
 * 생성 AI 차량 소유권 거래. 창작 거래소와 같은 세션·CSRF·Idempotency-Key·ETag 계약을 쓴다.
 * 요청은 차량 ID와 가격만 받는다. GLB 주소나 판매자·성능 값은 받지 않는다(알 수 없는 필드는 400).
 */
@RestController
@RequestMapping("/api/v1")
public class VehicleMarketController {
    private final VehicleMarketService market;
    private final jakarta.servlet.http.HttpServletRequest request;
    private final com.ssafy.seoulisland.admin.AdminGuard admins;
    public VehicleMarketController(VehicleMarketService market,jakarta.servlet.http.HttpServletRequest request,com.ssafy.seoulisland.admin.AdminGuard admins) {
        this.market=market; this.request=request; this.admins=admins;
    }
    private UUID account(Authentication auth) {
        var principal=(com.ssafy.seoulisland.identity.auth.PlayerPrincipal)auth.getPrincipal();
        String expected=request.getHeader("X-Player-ID");
        if(expected!=null && !principal.playerId().toString().equals(expected))
            throw new ApiProblem(409,"SESSION_CHANGED","로그인 계정이 바뀌었습니다. 다시 로그인 상태를 확인해 주세요.");
        return principal.accountId();
    }
    private ResponseEntity<?> result(Result r) { return ResponseEntity.status(r.status()).body(r.body()); }
    private void empty(String body) {
        if(body!=null && !body.isBlank()) throw new ApiProblem(400,"INVALID_REQUEST","요청 본문이 없는 API입니다.");
    }

    @GetMapping("/market/vehicle-listings")
    Object listings(Authentication auth,@RequestParam(required=false) String cursor,@RequestParam(defaultValue="20") int size) {
        account(auth); return market.listings(cursor,size);
    }
    @GetMapping("/market/vehicle-listings/{id}") ResponseEntity<?> listing(Authentication auth,@PathVariable UUID id) {
        var body=market.listingDetail(account(auth),id);
        return ResponseEntity.ok().eTag(MarketService.etag(((Number)body.get("listingVersion")).longValue())).body(body);
    }
    @PostMapping("/market/vehicle-listings") ResponseEntity<?> list(Authentication auth,@Valid @RequestBody CreateVehicleListing body,
            @RequestHeader("Idempotency-Key") String key) {
        return result(market.list(account(auth),body.vehicleAssetId(),body.price(),key));
    }
    @PatchMapping("/market/vehicle-listings/{id}") ResponseEntity<?> price(Authentication auth,@PathVariable UUID id,@Valid @RequestBody ChangePrice body,
            @RequestHeader("Idempotency-Key") String key,@RequestHeader(value="If-Match",required=false) String match) {
        return result(market.change(account(auth),id,body.price(),match,key));
    }
    @DeleteMapping("/market/vehicle-listings/{id}") ResponseEntity<?> cancel(Authentication auth,@PathVariable UUID id,
            @RequestHeader("Idempotency-Key") String key,@RequestHeader(value="If-Match",required=false) String match,@RequestBody(required=false) String body) {
        empty(body); return result(market.change(account(auth),id,null,match,key));
    }
    @PostMapping("/market/vehicle-listings/{id}/purchase") ResponseEntity<?> buy(Authentication auth,@PathVariable UUID id,
            @RequestHeader("Idempotency-Key") String key,@RequestHeader(value="If-Match",required=false) String match,@RequestBody(required=false) String body) {
        empty(body); return result(market.purchase(account(auth),id,match,key));
    }
    @GetMapping("/me/market/vehicles") Object mine(Authentication auth) { return market.myVehicles(account(auth)); }
    @GetMapping("/admin/market/vehicle-metrics") Object metrics(Authentication auth) {
        UUID account=account(auth); admins.require(account); return market.metrics(account);
    }
}
