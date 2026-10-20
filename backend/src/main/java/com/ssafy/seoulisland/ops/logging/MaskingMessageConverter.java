package com.ssafy.seoulisland.ops.logging;

import ch.qos.logback.classic.pattern.MessageConverter;
import ch.qos.logback.classic.spi.ILoggingEvent;

/** 평문 로그의 {@code %maskedMsg}. 메시지를 {@link LogMasker} 로 가린다 ({@code logback-spring.xml}). */
public class MaskingMessageConverter extends MessageConverter {

    @Override
    public String convert(ILoggingEvent event) {
        return LogMasker.mask(super.convert(event));
    }
}
