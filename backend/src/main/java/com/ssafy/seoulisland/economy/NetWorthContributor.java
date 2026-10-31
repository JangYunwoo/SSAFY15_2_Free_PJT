package com.ssafy.seoulisland.economy;

import java.util.UUID;

/** 순자산에 더할 추가 자산 (예: 4막 사업 자산). 빈으로 등록하면 {@link NetWorthService} 가 합친다. */
public interface NetWorthContributor {
    /** 화면 · 스냅샷 키 (예: "business"). */
    String key();

    /** 그 플레이어의 자산 평가액 (냥, 0 이상). */
    long value(UUID playerId);
}
