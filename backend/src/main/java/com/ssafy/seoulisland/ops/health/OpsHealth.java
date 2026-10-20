package com.ssafy.seoulisland.ops.health;

import org.springframework.boot.health.contributor.Status;

/**
 * 운영 health 공통 값.
 *
 * <p>{@link #DEGRADED} 는 "서버는 요청을 받을 수 있지만 생성 파이프라인에 문제가 있다"는 뜻이다.
 * worker 가 없어도 로그인·조회·저장은 되고 생성 요청은 대기열에 쌓였다가 worker 가 돌아오면
 * 처리된다. 그래서 DOWN(503) 으로 올리지 않고 200 으로 응답하되 상태 문자열로 알린다.
 * readiness 그룹에는 넣지 않는다. worker 가 죽었다고 백엔드를 트래픽에서 빼면 장애가 커진다.
 */
public final class OpsHealth {

    public static final Status DEGRADED = new Status("DEGRADED", "생성 파이프라인 일부가 정상이 아닙니다");

    private OpsHealth() {
    }
}
