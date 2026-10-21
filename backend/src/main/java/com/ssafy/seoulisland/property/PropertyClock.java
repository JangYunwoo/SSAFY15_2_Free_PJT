package com.ssafy.seoulisland.property;

import java.time.Instant;

/**
 * 부동산 수익 시계. 한 트랜잭션 안에서는 언제 불러도 같은 시각을 돌려준다.
 *
 * <p>운영은 {@link DbPropertyClock} (DB {@code CURRENT_TIMESTAMP}). 기기 시간은 쓰지 않는다.
 * 테스트는 가변 고정 시계로 바꿔 실제로 기다리지 않고 시간을 옮긴다.
 */
public interface PropertyClock {
    Instant now();
}
