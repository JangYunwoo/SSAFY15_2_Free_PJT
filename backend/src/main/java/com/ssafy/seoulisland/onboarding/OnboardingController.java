package com.ssafy.seoulisland.onboarding;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.onboarding.OnboardingDtos.Snapshot;

@RestController
@RequestMapping("/api/v1/me/onboarding")
public class OnboardingController {
    private final OnboardingService service;
    public OnboardingController(OnboardingService service) { this.service = service; }

    @GetMapping Snapshot get(@CurrentPlayer PlayerPrincipal me) { return service.get(me.playerId()); }
    @PostMapping("/start") Snapshot start(@CurrentPlayer PlayerPrincipal me) { return service.start(me.playerId()); }
    @PostMapping("/skip") Snapshot skip(@CurrentPlayer PlayerPrincipal me) { return service.skip(me.playerId()); }
    @PostMapping("/restart") Snapshot restart(@CurrentPlayer PlayerPrincipal me) { return service.restart(me.playerId()); }
}
