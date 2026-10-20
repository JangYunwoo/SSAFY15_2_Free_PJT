package com.ssafy.seoulisland.profile;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.profile.ProfileDtos.ProfileResponse;

import tools.jackson.databind.JsonNode;

/**
 * 내 게임 저장 데이터. 예전에는 브라우저 localStorage 에만 있던 값이다.
 *
 * <pre>
 * GET   /api/v1/me/profile  -> 200 { look, best, dex, house, settings, position }
 * PATCH /api/v1/me/profile  -> 200 (같은 모양)  보낸 키만 통째로 교체, "position": null 은 지움
 * </pre>
 */
@RestController
@RequestMapping("/api/v1/me/profile")
public class ProfileController {

    private final ProfileService profiles;

    public ProfileController(ProfileService profiles) {
        this.profiles = profiles;
    }

    @GetMapping
    public ProfileResponse get(@CurrentPlayer PlayerPrincipal me) {
        return profiles.get(me.playerId());
    }

    @PatchMapping
    public ProfileResponse patch(@CurrentPlayer PlayerPrincipal me, @RequestBody JsonNode body) {
        return profiles.patch(me.playerId(), body);
    }
}
