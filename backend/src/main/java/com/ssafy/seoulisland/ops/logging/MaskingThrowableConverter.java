package com.ssafy.seoulisland.ops.logging;

import org.springframework.boot.logging.logback.ExtendedWhitespaceThrowableProxyConverter;

import ch.qos.logback.classic.spi.IThrowableProxy;

/**
 * 평문 로그의 {@code %maskedEx}. 예외 메시지에도 비밀이 섞일 수 있어(드라이버·SDK 가 URL 이나
 * 헤더를 메시지에 싣는 경우) 스택 트레이스 전체를 {@link LogMasker} 로 가린다.
 */
public class MaskingThrowableConverter extends ExtendedWhitespaceThrowableProxyConverter {

    @Override
    protected String throwableProxyToString(IThrowableProxy tp) {
        return LogMasker.mask(super.throwableProxyToString(tp));
    }
}
