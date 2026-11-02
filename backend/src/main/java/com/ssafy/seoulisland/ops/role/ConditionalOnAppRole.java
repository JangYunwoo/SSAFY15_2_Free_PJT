package com.ssafy.seoulisland.ops.role;

import java.lang.annotation.Documented;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;
import org.springframework.context.annotation.Conditional;

/** 이 프로세스가 {@link #value()} 역할을 맡을 때만 Bean 을 만든다. {@code APP_ROLES} 가 비면 늘 만든다 (통합 모드). */
@Retention(RetentionPolicy.RUNTIME)
@Target({ElementType.TYPE, ElementType.METHOD})
@Documented
@Conditional(OnAppRoleCondition.class)
public @interface ConditionalOnAppRole {
    AppRole value();
}
