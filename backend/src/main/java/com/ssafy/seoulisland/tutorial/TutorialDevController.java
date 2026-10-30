package com.ssafy.seoulisland.tutorial;

import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.tutorial.TutorialService.Snapshot;

/**
 * 로컬 확인용: 내 튜토리얼을 신규 가입자처럼 처음부터 (화면의 ?tutorial=reset 이 부름).
 * local · test 프로필에만 있다. prod 에는 이 경로가 없다.
 *
 * <pre>POST /api/v1/dev/tutorial/reset</pre>
 */
@Profile({"local", "test"})
@RestController
@RequestMapping("/api/v1/dev/tutorial")
public class TutorialDevController {
    private final TutorialService service;

    public TutorialDevController(TutorialService service) { this.service = service; }

    @PostMapping("/reset") Snapshot reset(@CurrentPlayer PlayerPrincipal me) { return service.reset(me.playerId()); }
}
