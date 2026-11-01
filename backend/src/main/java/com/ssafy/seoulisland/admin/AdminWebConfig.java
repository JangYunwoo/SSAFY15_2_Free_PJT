package com.ssafy.seoulisland.admin;

import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/** 관리자 경로 안전망({@link AdminPathInterceptor}) 등록. */
@Configuration
class AdminWebConfig implements WebMvcConfigurer {

    private final AdminPathInterceptor adminPath;

    AdminWebConfig(AdminPathInterceptor adminPath) {
        this.adminPath = adminPath;
    }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(adminPath)
                .addPathPatterns(AdminPathInterceptor.ADMIN_PATTERN)
                .excludePathPatterns(AdminPathInterceptor.EXCLUDED_PATTERN);
    }
}
