package com.ssafy.seoulisland.admin;

import java.lang.annotation.Documented;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * 감사 로그를 남겨야 하는 관리자 핸들러 표시 (9번 2-b).
 *
 * <p>{@code /api/v1/admin/**} 의 POST · PUT · PATCH · DELETE 핸들러는 모두 붙인다 ({@code /admin/auth/**} 제외,
 * {@code AdminWriteAnnotationTest} 가 지킨다). 읽기인데 열람을 기록하는 핸들러(개인정보 · 채팅 · 증거)는 {@code read = true}.
 *
 * <p>{@link AdminPathInterceptor#afterCompletion} 이 2xx 로 끝났는데 {@link AdminAuditLog} 기록이 0건이고
 * {@link AdminAuditLog#noChange()} 표시도 없으면 {@code event=admin_audit_missing} 오류 로그 + 카운터
 * {@code admin.audit.missing{action}} 를 남긴다.
 */
@Documented
@Retention(RetentionPolicy.RUNTIME)
@Target(ElementType.METHOD)
public @interface AdminWrite {

    /** 남기는 {@code admin_actions.action} 코드 (여럿이면 대표 하나). */
    String value();

    /** 상태는 안 바꾸지만 열람을 기록하는 핸들러. */
    boolean read() default false;

    /**
     * 상태를 바꾸지 않아 기록이 없는 POST (미리보기 · 음성 미리 듣기 등). 누락 검사를 하지 않는다.
     * 쓰는 곳은 {@code AdminWriteAnnotationTest} 의 목록과 맞아야 한다.
     */
    boolean audited() default true;
}
