package com.ssafy.seoulisland.ops.role;

import java.util.LinkedHashMap;
import java.util.Map;
import javax.sql.DataSource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.health.contributor.Health;
import org.springframework.boot.health.contributor.HealthIndicator;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.Ordered;
import org.springframework.core.env.Environment;

/** 역할 Bean · 잘못된 노드 요청 필터 · 역할 health · 예약 작업 관문 (1번 작업 3 · 5 · 6단계) */
@Configuration
public class AppRoleConfig {

    private static final Logger log = LoggerFactory.getLogger(AppRoleConfig.class);

    @Bean
    public AppRoles appRoles(Environment env) {
        AppRoles roles = AppRoles.from(env);
        log.info("event=app_roles roles={} mode={}", roles.label(), roles.isAll() ? "all-in-one" : "split");
        return roles;
    }

    @Bean
    public FilterRegistrationBean<RoleRouteFilter> roleRouteFilter(AppRoles roles) {
        FilterRegistrationBean<RoleRouteFilter> reg = new FilterRegistrationBean<>(new RoleRouteFilter(roles));
        reg.setOrder(Ordered.HIGHEST_PRECEDENCE + 5);
        reg.addUrlPatterns("/api/*", "/ws/*");
        reg.setName("roleRouteFilter");
        return reg;
    }

    @Bean
    public FilterRegistrationBean<NodeAffinityFilter> nodeAffinityFilter(AppRoles roles,
            @Value("${app.instance-color:}") String color) {
        FilterRegistrationBean<NodeAffinityFilter> reg = new FilterRegistrationBean<>(new NodeAffinityFilter(roles, color));
        reg.setOrder(Ordered.HIGHEST_PRECEDENCE + 6);
        reg.addUrlPatterns("/api/*");
        reg.setName("nodeAffinityFilter");
        return reg;
    }

    /** {@code /actuator/health/role} — 이 컨테이너의 역할 · 색. 운영에서 어느 노드인지 바로 본다 */
    @Bean
    public HealthIndicator appRoleHealthIndicator(AppRoles roles, @Value("${app.instance-color:}") String color,
            org.springframework.beans.factory.ObjectProvider<com.ssafy.seoulisland.island.IslandOwnership> island) {
        return () -> {
            Map<String, Object> d = new LinkedHashMap<>();
            d.put("roles", roles.label());
            d.put("color", color.isBlank() ? "-" : color);
            com.ssafy.seoulisland.island.IslandOwnership o = island.getIfAvailable();
            if (o != null && roles.has(AppRole.MAIN)) {
                d.put("island.owner", o.owner()); // 섬(hello)을 받는 프로세스인가 (14번 T5). 잠금이 꺼져 있으면 늘 true
            }
            return Health.up().withDetails(d).build();
        };
    }

    @Bean
    public MainJobGate mainJobGate(AppRoles roles, DataSource dataSource) {
        return new MainJobGate(roles, dataSource);
    }
}
