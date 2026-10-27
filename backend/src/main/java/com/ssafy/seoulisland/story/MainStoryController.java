package com.ssafy.seoulisland.story;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.story.MainStoryDtos.Snapshot;

@RestController
@RequestMapping("/api/v1/me/main-story")
public class MainStoryController {
    private final MainStoryService service;

    public MainStoryController(MainStoryService service) { this.service = service; }

    @GetMapping
    Snapshot get(@CurrentPlayer PlayerPrincipal me) { return service.get(me.playerId()); }

    @PostMapping("/opt-in")
    Snapshot optIn(@CurrentPlayer PlayerPrincipal me) { return service.optIn(me.playerId()); }
}
