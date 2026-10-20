package com.ssafy.seoulisland.ops.logging;

import org.springframework.boot.json.JsonWriter.Members;
import org.springframework.boot.json.JsonWriter.ValueProcessor;
import org.springframework.boot.logging.structured.StructuredLoggingJsonMembersCustomizer;

/**
 * 구조화(JSON) 로그의 모든 문자열 값을 {@link LogMasker} 로 가린다.
 *
 * <p>{@code logging.structured.json.customizer} 로 등록한다 (application.yml). 메시지뿐 아니라
 * 스택 트레이스·MDC 값도 문자열이면 함께 거친다.
 */
public class LogMaskingJsonCustomizer implements StructuredLoggingJsonMembersCustomizer<Object> {

    @Override
    public void customize(Members<Object> members) {
        members.applyingValueProcessor(ValueProcessor.of(String.class, LogMasker::mask));
    }
}
