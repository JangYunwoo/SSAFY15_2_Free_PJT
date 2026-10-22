package com.ssafy.seoulisland.property;
import java.util.UUID;
import org.springframework.web.bind.annotation.*;
import org.springframework.security.core.Authentication;
import org.springframework.http.ResponseEntity;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;

@RestController
@RequestMapping("/api/v1/me/properties/{property}/shop")
public class PropertyShopController {
    private final PropertyShop shop;
    public PropertyShopController(PropertyShop shop) { this.shop=shop; }
    private UUID account(Authentication a) { return ((com.ssafy.seoulisland.identity.auth.PlayerPrincipal)a.getPrincipal()).accountId(); }
    record Trade(@NotBlank String itemCode,@NotBlank String side,@Min(1) @Max(99) int count) {
        @com.fasterxml.jackson.annotation.JsonAnySetter public void unknown(String k,Object v) { throw new IllegalArgumentException("알 수 없는 필드: "+k); }
    }
    @GetMapping Object stock(Authentication a,@PathVariable UUID property) { return shop.stock(account(a),property); }
    @PostMapping("/trades") ResponseEntity<?> trade(Authentication a,@PathVariable UUID property,@Valid @RequestBody Trade t,@RequestHeader("Idempotency-Key") String key) {
        var r=shop.trade(account(a),property,t.itemCode(),t.side(),t.count(),key);
        return ResponseEntity.status(r.status()).body(r.body());
    }
}
