package com.ssafy.seoulisland.admin.ops;

import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.global.request.RequestId;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Pattern;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import tools.jackson.databind.json.JsonMapper;

/**
 * 기능 스위치 {@code CASINO} 가 꺼지면 카지노 <b>새 판 입구</b>만 503 {@code FEATURE_DISABLED} 로 막는다 (9번 2-d).
 *
 * <p>카지노는 게임마다 컨트롤러가 따로라 입구를 주소로 모은다: 방 만들기 · 방 참가 · 슬롯 돌리기 · 라운지 입장 · 새 라운드 ·
 * 룰렛 자리 잡기 · 베팅. 진행 중 판 동작(actions) · 나가기 · 창 닫기 · 칩 바꾸기(돈 돌려받기) · 조회는 그대로 둔다.
 * 판단은 {@link FeatureSwitches} 메모리 값만 본다.
 */
@Component
public class CasinoSwitchFilter extends OncePerRequestFilter {

    static final Pattern NEW_GAME = Pattern.compile(
            "/api/v1/casino/(?:(?:blackjack|roulette|poker|marble)/rooms(?:/[^/]+/join)?"
                    + "|spins|slots/spins|lounge/(?:enter|rounds)|roulette/wheel/(?:seat|bets))/?");

    private final FeatureSwitches switches;
    private final JsonMapper json;

    public CasinoSwitchFilter(FeatureSwitches switches, JsonMapper json) {
        this.switches = switches;
        this.json = json;
    }

    static boolean newGame(String method, String path) {
        return "POST".equals(method) && NEW_GAME.matcher(path).matches();
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = request.getRequestURI().substring(request.getContextPath().length());
        return !newGame(request.getMethod(), path);
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        if (switches.isOn(FeatureSwitch.CASINO)) {
            chain.doFilter(request, response);
            return;
        }
        String message = switches.message(FeatureSwitch.CASINO);
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("code", ErrorCode.FEATURE_DISABLED.name());
        body.put("message", message);
        body.put("requestId", RequestId.current());
        body.put("details", Map.of("code", FeatureSwitch.CASINO.name(), "message", message));
        response.setStatus(ErrorCode.FEATURE_DISABLED.status().value());
        response.setContentType("application/json;charset=UTF-8");
        response.getWriter().write(json.writeValueAsString(body));
    }
}
