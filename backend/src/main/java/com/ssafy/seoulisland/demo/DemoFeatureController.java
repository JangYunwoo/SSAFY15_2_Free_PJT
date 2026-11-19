package com.ssafy.seoulisland.demo;

import java.util.Map;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** 화면이 서버와 같은 시연 스위치를 쓰게 한다 (꺼지면 화면도 가상 참가자 · 분신 · 차를 정리하고 예전 동작). */
@RestController
@RequestMapping("/api/v1/demo")
class DemoFeatureController {
    private final CompanionDemo companion;

    DemoFeatureController(CompanionDemo companion) {
        this.companion = companion;
    }

    @GetMapping("/features")
    Map<String, Boolean> features() {
        return Map.of("companion", companion.enabled());
    }
}
