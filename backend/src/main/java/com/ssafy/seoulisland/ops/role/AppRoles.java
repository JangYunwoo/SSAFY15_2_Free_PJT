package com.ssafy.seoulisland.ops.role;

import java.util.Collections;
import java.util.EnumSet;
import java.util.Set;
import java.util.stream.Collectors;
import org.springframework.core.env.Environment;

/**
 * 이 프로세스가 맡은 역할 묶음. 설정 {@code app.roles} (환경 변수 {@code APP_ROLES}), 예: {@code main}, {@code arena},
 * {@code arena,racing}. 구분자는 쉼표 · {@code |} · 공백.
 *
 * <p><b>비어 있으면 모든 역할</b> — 예전 통합 모드 그대로라 값을 지우는 것만으로 바로 롤백된다.
 */
public final class AppRoles {

    public static final String PROPERTY = "app.roles";

    /** 통합 모드 (값 없음) */
    public static final AppRoles ALL = new AppRoles(EnumSet.allOf(AppRole.class), true);

    private final Set<AppRole> roles;
    private final boolean all;

    private AppRoles(Set<AppRole> roles, boolean all) {
        this.roles = Collections.unmodifiableSet(roles);
        this.all = all;
    }

    public static AppRoles parse(String raw) {
        if (raw == null || raw.isBlank()) return ALL;
        EnumSet<AppRole> set = EnumSet.noneOf(AppRole.class);
        for (String part : raw.split("[,|\s]+")) {
            if (!part.isBlank()) set.add(AppRole.of(part));
        }
        if (set.isEmpty()) return ALL;
        return new AppRoles(set, set.size() == AppRole.values().length);
    }

    public static AppRoles from(Environment env) {
        return parse(env.getProperty(PROPERTY, ""));
    }

    public boolean has(AppRole role) {
        return roles.contains(role);
    }

    /** 세 역할을 모두 맡는가 (값이 비었거나 셋 다 적음) */
    public boolean isAll() {
        return all;
    }

    public Set<AppRole> roles() {
        return roles;
    }

    /** 지표 · 로그용 이름. 통합 모드는 {@code all} */
    public String label() {
        return all ? "all" : roles.stream().map(AppRole::id).collect(Collectors.joining(","));
    }

    @Override
    public String toString() {
        return label();
    }
}
