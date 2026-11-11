package com.ssafy.seoulisland.coop;

import java.util.List;
import java.util.Map;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/**
 * 협동 건설 퀘스트 (docs/designs/coop-build-quest.md).
 *
 * <pre>
 * GET  /api/v1/coop/sites                 현장 배치 · 완공도 · 지금 판 상태 (손님도 봄)
 * GET  /api/v1/coop/me                    내가 참여 중인 판 (새로고침 뒤 복귀). 없으면 204
 * POST /api/v1/coop/sites/{siteId}/join   현장 근처에서 참여 (없으면 새 판)
 * POST /api/v1/coop/leave                 나가기 (근무 모드는 완료 작업분 중도 정산)
 * POST /api/v1/coop/ready                 { ready: true|false }
 * POST /api/v1/coop/shift                 방장 근무 시간 선택 { minutes: 1|3|5 }
 * </pre>
 *
 * <p>판 안의 행동(줍기 · 납품 · 조립)은 섬 WebSocket 의 {@code coop.*} 메시지로 받는다.
 * 점수 · 보상을 받는 API 는 없다. 시작 · 끝 · 금액은 서버가 정한다.
 */
@RestController
@RequestMapping("/api/v1/coop")
public class CoopController {

    private final CoopService coop;

    public CoopController(CoopService coop) {
        this.coop = coop;
    }

    record Ready(Boolean ready) {
    }
    record Shift(Integer minutes) {}
    record Join(Boolean team, Boolean lab) { Join(Boolean team){this(team,false);} }

    @GetMapping("/sites")
    Map<String, List<Map<String, Object>>> sites() {
        return Map.of("items", coop.sites());
    }

    @GetMapping("/me")
    ResponseEntity<Map<String, Object>> me(@CurrentPlayer PlayerPrincipal me) {
        Map<String, Object> s = coop.me(me.playerId());
        return s == null ? ResponseEntity.noContent().build() : ResponseEntity.ok(s);
    }

    @PostMapping("/sites/{siteId}/join")
    Map<String, Object> join(@CurrentPlayer PlayerPrincipal me, @PathVariable String siteId,
            @RequestBody(required = false) Join body) {
        return body != null && Boolean.TRUE.equals(body.team())
                ? coop.joinTeam(me.playerId(), me.nickname(), siteId,Boolean.TRUE.equals(body.lab()))
                : coop.join(me.playerId(), me.nickname(), siteId,1);
    }

    @PostMapping("/shift")
    Map<String,Object> shift(@CurrentPlayer PlayerPrincipal me,@RequestBody Shift body){
        return coop.shift(me.playerId(),body.minutes()==null?0:body.minutes());
    }

    @PostMapping("/leave")
    Map<String, Object> leave(@CurrentPlayer PlayerPrincipal me) {
        return coop.leave(me.playerId());
    }

    @PostMapping("/ready")
    Map<String, Object> ready(@CurrentPlayer PlayerPrincipal me, @RequestBody(required = false) Ready body) {
        boolean ready = body == null || body.ready() == null || body.ready();
        return coop.ready(me.playerId(), ready);
    }
}
