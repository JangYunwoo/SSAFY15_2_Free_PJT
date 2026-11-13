package com.ssafy.seoulisland.agent;

import java.util.UUID;

/**
 * 매물의 실제 상태 (docs/agents/ai-citizen-runtime-consistency.md 문제 B).
 *
 * <p>집을 사도 {@code property_parcels.sale_status} 는 바뀌지 않는다. 실제 소유의 기준은 풀리지 않은 {@code property_instances} 행이다
 * (구매 API {@code PropertyService.purchase} 의 PARCEL_SOLD · ALREADY_OWNED 와 같은 기준).
 * 매물 목록 {@code PropertyEconomyService.parcelView} 가 이미 같은 규칙으로 보여 준다 — AI 하네스의 precheck · 운영 단계 허가도 같게 맞춘다:
 * <ul>
 *   <li>주인이 이 계정 → MINE</li>
 *   <li>주인이 다른 계정 → SOLD (sale_status 가 AVAILABLE 로 남아 있어도)</li>
 *   <li>주인 없음 · sale_status AVAILABLE → AVAILABLE</li>
 *   <li>주인 없음 · 그 밖 → UNAVAILABLE</li>
 * </ul>
 */
final class AgentParcelStatus {

    private AgentParcelStatus() {
    }

    static String of(String saleStatus, UUID owner, UUID player) {
        if (owner != null) return owner.equals(player) ? "MINE" : "SOLD";
        return "AVAILABLE".equals(saleStatus) ? "AVAILABLE" : "UNAVAILABLE";
    }
}
