package com.ssafy.seoulisland.global.config;

import java.util.List;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.method.support.HandlerMethodArgumentResolver;
import org.springframework.web.servlet.config.annotation.CorsRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

import com.ssafy.seoulisland.identity.auth.CurrentPlayerArgumentResolver;

/**
 * 프론트(Vite 개발 서버·배포 주소)에서 /api 를 부를 수 있게 CORS 허용 + 컨트롤러 파라미터 확장.
 *
 * <p>이 설정은 {@code SecurityConfig} 의 {@code http.cors()} 가 쓰는 CORS 원본이기도 하다
 * (Spring Security 는 {@code WebMvcConfigurer} 가 등록한 매핑을 그대로 가져다 쓴다).
 */
@Configuration
public class WebConfig implements WebMvcConfigurer {

    private final String[] allowedOrigins;
    private final CurrentPlayerArgumentResolver currentPlayerArgumentResolver;

    public WebConfig(@Value("${app.cors.allowed-origins}") String[] allowedOrigins,
            CurrentPlayerArgumentResolver currentPlayerArgumentResolver) {
        this.allowedOrigins = allowedOrigins;
        this.currentPlayerArgumentResolver = currentPlayerArgumentResolver;
    }

    @Override
    public void addCorsMappings(CorsRegistry registry) {
        // /api/** 는 /api/v1/** 까지 함께 덮는다 (접두사 매칭).
        registry.addMapping("/api/**")
                // allowCredentials(true) 를 쓰므로 allowedOrigins 는 반드시 명시 목록이어야 한다.
                // "*" 를 쓰면 기동 시 예외가 나고, 무엇보다 아무 사이트나 세션 쿠키를 달고
                // 요청할 수 있게 된다. app.cors.allowed-origins 는 허용 목록으로만 유지한다.
                .allowedOrigins(allowedOrigins)
                .allowedMethods("GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS")
                // Idempotency-Key · X-Request-Id · Content-Type 을 그대로 통과시킨다.
                .allowedHeaders("*")
                .exposedHeaders("X-Request-Id", "ETag")
                // 프론트가 credentials: 'include' 로 세션 쿠키를 보낸다 (frontend/src/api/v1.js).
                .allowCredentials(true);
    }

    @Override
    public void addArgumentResolvers(List<HandlerMethodArgumentResolver> resolvers) {
        // @CurrentPlayer PlayerPrincipal me — 행위자 id 가 서버로 들어오는 유일한 통로
        resolvers.add(currentPlayerArgumentResolver);
    }
}
