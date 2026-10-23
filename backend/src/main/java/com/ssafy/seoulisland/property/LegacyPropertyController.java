package com.ssafy.seoulisland.property;

import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.shop.ShopDtos.HouseRequest;

import jakarta.validation.Valid;

// 로그인 없이 id 만으로 벨·기록·소지품을 바꾸는 예전 데모 API. 지금 프론트는 /api/v1 만 쓴다.
// local · test 프로필에만 있다. prod 에는 이 경로가 없다 (SecurityConfig 도 막는다).
@Profile({"local", "test"})
@RestController
@RequestMapping("/api/players/{playerId}/properties")
public class LegacyPropertyController {
    private final LegacyPropertyService service;

    public LegacyPropertyController(LegacyPropertyService service) { this.service = service; }

    @GetMapping
    public LegacyPropertyService.PropertyState get(@PathVariable Long playerId) {
        return service.get(playerId);
    }

    @PostMapping("/{propertyId}/buy")
    public LegacyPropertyService.PropertyState buy(@PathVariable Long playerId, @PathVariable String propertyId) {
        return service.buyProperty(playerId, propertyId);
    }

    @PostMapping("/furniture/{itemId}/buy")
    public LegacyPropertyService.PropertyState buyFurniture(@PathVariable Long playerId, @PathVariable String itemId) {
        return service.buyFurniture(playerId, itemId);
    }

    @PutMapping("/{propertyId}/layout")
    public LegacyPropertyService.PropertyState layout(@PathVariable Long playerId, @PathVariable String propertyId,
                                                @Valid @RequestBody HouseRequest request) {
        return service.saveLayout(playerId, propertyId, request.items());
    }
}
