package com.ssafy.seoulisland.identity.auth;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;

import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.session.web.http.HttpSessionIdResolver;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 오래 켜 둔 게임 화면의 로그인 유지 ({@code POST /api/v1/auth/keepalive}, 로그인 필요).
 *
 * <p>섬에서 노는 동안의 통신은 웹소켓이라 서버 세션의 마지막 사용 시각이 늘지 않는다. 화면이 몇 분마다 이걸 불러
 * 세션 시간을 늘리고, 쿠키 수명(로그인할 때 한 번 정해짐)도 지금부터 다시 센다.
 * 로그인이 이미 풀렸으면 보안 필터가 401 을 준다 (화면은 그대로 두고 다음 요청에서 안내).
 */
@RestController
@RequestMapping("/api/v1/auth")
public class SessionKeepAliveController {

    private final HttpSessionIdResolver sessionIds;

    public SessionKeepAliveController(HttpSessionIdResolver sessionIds) {
        this.sessionIds = sessionIds;
    }

    @PostMapping("/keepalive")
    public ResponseEntity<Void> keepAlive(HttpServletRequest request, HttpServletResponse response) {
        HttpSession session = request.getSession(false); // 가져오기만 해도 마지막 사용 시각이 지금으로
        if (session != null) {
            sessionIds.setSessionId(request, response, session.getId()); // 쿠키 Max-Age 를 지금부터 다시
        }
        return ResponseEntity.noContent().cacheControl(CacheControl.noStore()).build();
    }
}
