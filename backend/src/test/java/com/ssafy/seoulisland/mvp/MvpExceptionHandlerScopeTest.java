package com.ssafy.seoulisland.mvp;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.HandlerTypePredicate;

import com.ssafy.seoulisland.fishing.FishingMarketController;

class MvpExceptionHandlerScopeTest {

    @Test
    @DisplayName("낚시 판매 안내(ApiProblem)는 '서버에서 문제가 생겼습니다' 대신 그대로 보인다 — fishing 이 안내 담당 범위에 있다")
    void 낚시_컨트롤러는_안내_담당_범위() {
        RestControllerAdvice advice = MvpExceptionHandler.class.getAnnotation(RestControllerAdvice.class);
        HandlerTypePredicate scope = HandlerTypePredicate.forBasePackage(advice.basePackages());
        assertThat(scope.test(FishingMarketController.class)).isTrue();
    }
}
