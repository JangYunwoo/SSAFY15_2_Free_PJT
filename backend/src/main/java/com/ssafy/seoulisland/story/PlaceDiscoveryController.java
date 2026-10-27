package com.ssafy.seoulisland.story;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.story.PlaceDiscoveryService.Discovery;
import com.ssafy.seoulisland.story.PlaceDiscoveryService.DiscoverySnapshot;
import com.ssafy.seoulisland.story.PlaceDiscoveryService.ExploredCell;

@RestController
@RequestMapping("/api/v1/me/place-discoveries")
public class PlaceDiscoveryController {
    private final PlaceDiscoveryService service;
    public PlaceDiscoveryController(PlaceDiscoveryService service) { this.service = service; }

    public record VisitRequest(String placeCode) {}

    @GetMapping DiscoverySnapshot list(@CurrentPlayer PlayerPrincipal me) { return service.list(me.playerId()); }
    @PostMapping("/visit") Discovery visit(@CurrentPlayer PlayerPrincipal me, @RequestBody VisitRequest body) {
        return service.discoverVisit(me.playerId(), body.placeCode());
    }
    @PostMapping("/explore") ExploredCell explore(@CurrentPlayer PlayerPrincipal me) {
        return service.exploreCurrentArea(me.playerId());
    }
}
