package com.ssafy.seoulisland.fishing;

import java.util.Map;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;

/** 물고기 도감 읽기 (내 도감 · 어종 상세) · 낚시 기능 플래그 */
@RestController
@RequestMapping("/api/v1/fishing")
public class FishCollectionController {
    private final FishCollectionService collection;
    private final FishingFlags flags;

    public FishCollectionController(FishCollectionService collection, FishingFlags flags) {
        this.collection = collection;
        this.flags = flags;
    }

    @GetMapping("/flags")
    public Map<String, Boolean> flags(@CurrentPlayer PlayerPrincipal me) {
        return flags.all();
    }

    @GetMapping("/collection")
    public Map<String, Object> mine(@CurrentPlayer PlayerPrincipal me) {
        requireOn();
        return collection.mine(me.playerId());
    }

    @GetMapping("/collection/{code}")
    public Map<String, Object> detail(@CurrentPlayer PlayerPrincipal me, @PathVariable String code) {
        requireOn();
        return collection.detail(me.playerId(), code);
    }

    private void requireOn() {
        if (!flags.on(FishingFlags.FISH_COLLECTION)) throw new ApiProblem(404, "FISH_COLLECTION_OFF", "물고기 도감이 잠시 꺼져 있어요.");
    }
}
