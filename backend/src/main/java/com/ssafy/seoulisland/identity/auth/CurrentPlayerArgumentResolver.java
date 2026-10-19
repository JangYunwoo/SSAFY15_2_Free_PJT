package com.ssafy.seoulisland.identity.auth;

import org.springframework.core.MethodParameter;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.bind.support.WebDataBinderFactory;
import org.springframework.web.context.request.NativeWebRequest;
import org.springframework.web.method.support.HandlerMethodArgumentResolver;
import org.springframework.web.method.support.ModelAndViewContainer;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;

/**
 * {@code @CurrentPlayer PlayerPrincipal me} 를 세션 {@code SecurityContext} 에서 꺼낸다.
 *
 * <p>{@link com.ssafy.seoulisland.global.config.WebConfig} 가 등록한다. 익명 요청이면
 * {@code AUTH_REQUIRED}(401) 를 던지고, 그 예외는
 * {@link com.ssafy.seoulisland.global.error.ApiV1ExceptionHandler} 가 v1 오류 형식으로 바꾼다.
 * (경로 규칙상 {@code /api/v1} 은 이미 인증을 요구하므로 보통 여기까지 오지 않지만,
 * permitAll 경로에서도 같은 어노테이션을 쓰다가 실수로 null 이 들어가는 일을 막는다.)
 */
@Component
public class CurrentPlayerArgumentResolver implements HandlerMethodArgumentResolver {

    @Override
    public boolean supportsParameter(MethodParameter parameter) {
        return parameter.hasParameterAnnotation(CurrentPlayer.class)
                && PlayerPrincipal.class.isAssignableFrom(parameter.getParameterType());
    }

    @Override
    public Object resolveArgument(MethodParameter parameter, ModelAndViewContainer mavContainer,
            NativeWebRequest webRequest, WebDataBinderFactory binderFactory) {
        Authentication authentication = SecurityContextHolder.getContextHolderStrategy().getContext().getAuthentication();
        if (authentication == null || !authentication.isAuthenticated()
                || authentication instanceof AnonymousAuthenticationToken
                || !(authentication.getPrincipal() instanceof PlayerPrincipal principal)) {
            throw ApiV1Exception.of(ErrorCode.AUTH_REQUIRED);
        }
        return principal;
    }
}
