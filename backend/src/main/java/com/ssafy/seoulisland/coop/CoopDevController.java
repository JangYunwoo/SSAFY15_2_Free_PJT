package com.ssafy.seoulisland.coop;

import java.util.Map;

import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 시연 준비용: 공사 현장 완공도를 직접 맞춘다 (단계도 다시 계산해 섬 모두에게 알림).
 * local · test 프로필에만 있다. prod 에는 이 경로가 없다.
 *
 * <pre>POST /api/v1/dev/coop/sites/{siteId}/progress  { progress: 50 }</pre>
 */
@Profile({"local", "test"})
@RestController
@RequestMapping("/api/v1/dev/coop")
public class CoopDevController {

    private final CoopService coop;

    public CoopDevController(CoopService coop) {
        this.coop = coop;
    }

    record Progress(Integer progress) {
    }

    @PostMapping("/sites/{siteId}/progress")
    Map<String, Object> progress(@PathVariable String siteId, @RequestBody Progress body) {
        return coop.devSetProgress(siteId, body == null || body.progress() == null ? 0 : body.progress());
    }
}
