package com.ssafy.seoulisland.demo;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * 발표 시연 스위치: 말을 건 주민이 끝인사 전까지 계속 따라오고, 게임 · 낚시 · 배 · 차 · 옷가게를 함께하는 연출.
 * 서버와 화면이 같은 값을 쓴다 ({@code GET /api/v1/demo/features}). 끄면({@code DEMO_COMPANION_ENABLED=false}) 예전 동작으로 돌아간다.
 * 상태는 메모리 · 화면에만 있고 DB 에 새로 쓰는 것이 없다 (롤백 시 정리할 데이터 없음).
 */
@Component
public class CompanionDemo {
    private final boolean enabled;

    public CompanionDemo(@Value("${app.demo.companion.enabled:false}") boolean enabled) {
        this.enabled = enabled;
    }

    public boolean enabled() {
        return enabled;
    }

    /** 테스트 · 스프링 밖에서 쓰는 고정 값 */
    public static CompanionDemo of(boolean enabled) {
        return new CompanionDemo(enabled);
    }
}
