package com.ssafy.seoulisland.property;

import java.util.List;
import java.util.Map;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

/**
 * 기동: 이미 다 팔린 송파 아파트 · 오피스텔의 윗층을 푼다 ({@link PropertyService#releaseSoldOutResidenceFloors}).
 * 평소에는 마지막 세대를 산 구매가 풀고, 이건 그 전에 다 팔린 건물을 위한 것. 건물마다 같은 advisory lock 이라 여러 대가 같이 떠도 한 번만 푼다.
 */
@Component
public class ResidenceFloorSweep {

    private static final Logger log = LoggerFactory.getLogger(ResidenceFloorSweep.class);

    private final PropertyService properties;

    public ResidenceFloorSweep(PropertyService properties) {
        this.properties = properties;
    }

    @EventListener(ApplicationReadyEvent.class)
    public Map<String, List<Integer>> sweep() {
        try {
            Map<String, List<Integer>> released = properties.releaseSoldOutResidenceFloors();
            if (!released.isEmpty()) {
                log.info("주거 건물 윗층 분양: {}", released);
            }
            return released;
        } catch (RuntimeException e) {
            log.warn("주거 건물 윗층 분양 확인 실패", e);
            return Map.of();
        }
    }
}
