package com.ssafy.seoulisland.identity.auth;

import java.lang.annotation.Documented;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * 현재 세션의 {@link PlayerPrincipal} 을 컨트롤러 파라미터로 받는다.
 *
 * <pre>
 * public Response buy(&#64;CurrentPlayer PlayerPrincipal me, &#64;RequestBody BuyRequest req) { ... }
 * </pre>
 *
 * <p>서버가 행위자를 정하는 유일한 통로다. 요청 본문이 보낸 {@code playerId} 는 믿지 않는다.
 * 로그인하지 않은 요청이면 {@link CurrentPlayerArgumentResolver} 가
 * {@code AUTH_REQUIRED}(401) 로 끊는다.
 */
@Target(ElementType.PARAMETER)
@Retention(RetentionPolicy.RUNTIME)
@Documented
public @interface CurrentPlayer {
}
