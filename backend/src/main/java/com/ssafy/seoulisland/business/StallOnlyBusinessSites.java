package com.ssafy.seoulisland.business;

import java.util.List;
import java.util.UUID;

import org.springframework.stereotype.Component;

/** 기본 사업장 판정: 고를 수 있는 부동산 사업장이 없다 → 모두 노점. 11번이 부동산 사업장 규칙을 {@code @Primary} 로 넣으면 대신 쓰인다. */
@Component
public class StallOnlyBusinessSites implements BusinessSiteProvider {
    @Override
    public List<Site> eligibleSites(UUID playerId) {
        return List.of();
    }
}
