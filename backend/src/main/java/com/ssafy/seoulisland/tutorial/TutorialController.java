package com.ssafy.seoulisland.tutorial;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.tutorial.TutorialService.Snapshot;

/**
 * 신규 가입자 첫 튜토리얼 진행.
 *
 * <pre>
 * GET  /api/v1/me/tutorial          → { status: ACTIVE|COMPLETED|SKIPPED, step: ARRIVAL|TALK|TOUR|DONE, active, completedAt }
 * PUT  /api/v1/me/tutorial/step     { step: TALK|TOUR }   (앞으로만)
 * POST /api/v1/me/tutorial/finish   { skipped: true|false }
 * </pre>
 */
@RestController
@RequestMapping("/api/v1/me/tutorial")
public class TutorialController {
    private final TutorialService service;

    public TutorialController(TutorialService service) { this.service = service; }

    record Step(String step) {}
    record Finish(Boolean skipped) {}

    @GetMapping Snapshot get(@CurrentPlayer PlayerPrincipal me) { return service.get(me.playerId()); }

    @PutMapping("/step") Snapshot step(@CurrentPlayer PlayerPrincipal me, @RequestBody Step body) {
        return service.advance(me.playerId(), body == null ? null : body.step());
    }

    @PostMapping("/finish") Snapshot finish(@CurrentPlayer PlayerPrincipal me, @RequestBody(required = false) Finish body) {
        return service.finish(me.playerId(), body != null && Boolean.TRUE.equals(body.skipped()));
    }
}
