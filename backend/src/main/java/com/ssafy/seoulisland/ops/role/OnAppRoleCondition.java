package com.ssafy.seoulisland.ops.role;

import java.util.Map;
import org.springframework.context.annotation.Condition;
import org.springframework.context.annotation.ConditionContext;
import org.springframework.core.type.AnnotatedTypeMetadata;

class OnAppRoleCondition implements Condition {
    @Override
    public boolean matches(ConditionContext context, AnnotatedTypeMetadata metadata) {
        Map<String, Object> attrs = metadata.getAnnotationAttributes(ConditionalOnAppRole.class.getName());
        if (attrs == null) return true;
        AppRole role = (AppRole) attrs.get("value");
        return AppRoles.from(context.getEnvironment()).has(role);
    }
}
