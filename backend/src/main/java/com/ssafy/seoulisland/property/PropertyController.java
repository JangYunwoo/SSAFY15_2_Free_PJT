package com.ssafy.seoulisland.property;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.shop.ShopDtos.HouseRequest;

import jakarta.validation.Valid;

@RestController
@RequestMapping("/api/players/{playerId}/properties")
public class PropertyController {
    private final PropertyService service;

    public PropertyController(PropertyService service) { this.service = service; }

    @GetMapping
    public PropertyService.PropertyState get(@PathVariable Long playerId) {
        return service.get(playerId);
    }

    @PostMapping("/{propertyId}/buy")
    public PropertyService.PropertyState buy(@PathVariable Long playerId, @PathVariable String propertyId) {
        return service.buyProperty(playerId, propertyId);
    }

    @PostMapping("/furniture/{itemId}/buy")
    public PropertyService.PropertyState buyFurniture(@PathVariable Long playerId, @PathVariable String itemId) {
        return service.buyFurniture(playerId, itemId);
    }

    @PutMapping("/{propertyId}/layout")
    public PropertyService.PropertyState layout(@PathVariable Long playerId, @PathVariable String propertyId,
                                                @Valid @RequestBody HouseRequest request) {
        return service.saveLayout(playerId, propertyId, request.items());
    }
}
