package com.ssafy.seoulisland.mvp;

import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.annotation.Order;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;
import tools.jackson.databind.json.JsonMapper;

@Configuration
public class SecurityConfig {
    @Bean PasswordEncoder passwordEncoder() { return new BCryptPasswordEncoder(); }
    @Bean SecurityContextRepository securityContextRepository() { return new HttpSessionSecurityContextRepository(); }

    @Bean
    @Order(1)
    SecurityFilterChain apiSecurity(HttpSecurity http, SecurityContextRepository contexts, JsonMapper mapper,
            @Value("${app.cors.allowed-origins}") String[] origins) throws Exception {
        var cors = new CorsConfiguration();
        cors.setAllowedOrigins(List.of(origins));
        cors.setAllowedMethods(List.of("GET", "POST", "OPTIONS"));
        cors.setAllowedHeaders(List.of("Content-Type", "X-CSRF-TOKEN", "Idempotency-Key"));
        cors.setAllowCredentials(true);
        var source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/**", cors);
        http.securityMatcher("/api/v1/**")
            .cors(c -> c.configurationSource(source))
            .securityContext(c -> c.securityContextRepository(contexts))
            .authorizeHttpRequests(a -> a
                .requestMatchers("/api/v1/auth/csrf", "/api/v1/auth/signup", "/api/v1/auth/login").permitAll()
                .anyRequest().authenticated())
            .requestCache(c -> c.disable())
            .logout(c -> c.disable())
            .exceptionHandling(e -> e
                .authenticationEntryPoint((request, response, error) -> {
                    response.setStatus(401);
                    response.setContentType("application/json;charset=UTF-8");
                    response.getWriter().write(mapper.writeValueAsString(MvpExceptionHandler.body(
                        "AUTH_REQUIRED", "로그인이 필요합니다.", Map.of())));
                })
                .accessDeniedHandler((request, response, error) -> {
                    response.setStatus(403);
                    response.setContentType("application/json;charset=UTF-8");
                    response.getWriter().write(mapper.writeValueAsString(MvpExceptionHandler.body(
                        "CSRF_OR_ACCESS_DENIED", "CSRF 토큰 또는 접근 권한을 확인해 주세요.", Map.of())));
                }));
        return http.build();
    }

    @Bean
    @Order(2)
    SecurityFilterChain legacySecurity(HttpSecurity http,
            @Value("${app.legacy-api.enabled:false}") boolean legacyEnabled) throws Exception {
        // 기존 테스트만 데모 API 허용. 로컬/운영에서 익명 코인 지급 API를 차단한다.
        http.csrf(c -> c.disable()).authorizeHttpRequests(a -> {
            if (legacyEnabled) a.anyRequest().permitAll();
            else a.anyRequest().denyAll();
        });
        return http.build();
    }
}
