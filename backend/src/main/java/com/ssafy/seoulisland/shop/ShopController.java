package com.ssafy.seoulisland.shop;

import java.util.List;

import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.player.PlayerDtos.PlayerResponse;
import com.ssafy.seoulisland.shop.ShopDtos.HouseRequest;
import com.ssafy.seoulisland.shop.ShopDtos.LookRequest;
import com.ssafy.seoulisland.shop.ShopDtos.TradeRequest;

import jakarta.validation.Valid;

// 로그인 없이 id 만으로 벨·기록·소지품을 바꾸는 예전 데모 API. 지금 프론트는 /api/v1 만 쓴다.
// local · test 프로필에만 있다. prod 에는 이 경로가 없다 (SecurityConfig 도 막는다).
@Profile({"local", "test"})
@RestController
public class ShopController {

    private final ShopService service;
    private final ItemCatalog catalog;

    public ShopController(ShopService service, ItemCatalog catalog) {
        this.service = service;
        this.catalog = catalog;
    }

    @GetMapping("/api/shop/items")
    public List<ItemCatalog.Item> items() {
        return catalog.all();
    }

    @PostMapping("/api/players/{id}/items/buy")
    public PlayerResponse buy(@PathVariable Long id, @Valid @RequestBody TradeRequest req) {
        return service.buy(id, req.itemId(), req.countOrOne());
    }

    @PostMapping("/api/players/{id}/items/sell")
    public PlayerResponse sell(@PathVariable Long id, @Valid @RequestBody TradeRequest req) {
        return service.sell(id, req.itemId(), req.countOrOne());
    }

    @PostMapping("/api/players/{id}/look")
    public PlayerResponse look(@PathVariable Long id, @Valid @RequestBody LookRequest req) {
        return service.changeLook(id, req.look(), req.service());
    }

    @PutMapping("/api/players/{id}/house")
    public PlayerResponse house(@PathVariable Long id, @Valid @RequestBody HouseRequest req) {
        return service.saveHouse(id, req.items());
    }
}
