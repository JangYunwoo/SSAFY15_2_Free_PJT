package com.ssafy.seoulisland.ops;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

import com.ssafy.seoulisland.ops.logging.JobMdcInterceptor;

/** 운영 설정 묶음(app.ops.*)과 로그 문맥(jobId·workerId) 인터셉터를 켠다. */
@Configuration
@EnableConfigurationProperties({OpsProperties.class, OpsThresholds.class})
public class OpsConfig implements WebMvcConfigurer {

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(new JobMdcInterceptor());
    }
}
