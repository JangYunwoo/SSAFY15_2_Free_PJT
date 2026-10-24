package com.ssafy.seoulisland.admin;

import com.ssafy.seoulisland.mvp.ApiProblem;
import java.util.Map;

/** 코인 조정 한도 판정. DB 를 읽는 쪽과 나눠 숫자만으로 확인할 수 있게 둔다. */
final class CoinLimits {

    private CoinLimits() {
    }

    /**
     * @param amount         이번 조정 (+ 지급, - 회수)
     * @param adminUsedToday 이 관리자가 오늘 움직인 벨 (절댓값 합)
     * @param issuedToday    서버 전체가 오늘 관리자 지급(+)으로 만든 벨
     */
    static void check(AdminProperties limits, long amount, long adminUsedToday, long issuedToday) {
        if (amount == 0) {
            throw new ApiProblem(400, "INVALID_AMOUNT", "0 이 아닌 금액을 넣어 주세요.");
        }
        long size = Math.abs(amount);
        if (size > limits.coinLimitSingle()) {
            throw new ApiProblem(409, "ADMIN_SINGLE_LIMIT",
                    "한 번에 " + limits.coinLimitSingle() + "벨까지만 바꿀 수 있어요. 더 크게 하려면 보상 캠페인을 쓰거나 설정값을 바꿔 다시 배포하세요.",
                    Map.of("limit", limits.coinLimitSingle()));
        }
        if (adminUsedToday + size > limits.coinLimitDaily()) {
            throw new ApiProblem(409, "ADMIN_DAILY_LIMIT", "오늘 관리자 한 명이 움직일 수 있는 벨을 넘어요.",
                    Map.of("limit", limits.coinLimitDaily(), "used", adminUsedToday));
        }
        if (amount > 0 && issuedToday + amount > limits.dailyIssueBudget()) {
            throw new ApiProblem(409, "ISSUE_BUDGET_EXCEEDED", "오늘 서버 전체 지급 예산을 넘어요.",
                    Map.of("budget", limits.dailyIssueBudget(), "issued", issuedToday));
        }
    }
}
