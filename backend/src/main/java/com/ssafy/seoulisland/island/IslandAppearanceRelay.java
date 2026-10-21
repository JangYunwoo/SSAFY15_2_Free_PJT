package com.ssafy.seoulisland.island;

import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

import com.ssafy.seoulisland.vehicle.VehicleAppearanceService.AppearanceChanged;

/**
 * 차 외형 저장이 <b>커밋된 뒤</b> 섬에 알린다.
 *
 * <p>커밋 전에 알리면 롤백된 색이 다른 주민 화면에 남을 수 있다. 섬 전송이 실패해도 저장 결과에는 영향이 없다.
 */
@Component
class IslandAppearanceRelay {

    private final Island island;

    IslandAppearanceRelay(Island island) {
        this.island = island;
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    void onAppearanceChanged(AppearanceChanged event) {
        island.appearanceChanged(event.vehicleAssetId(), event.appearanceRevision(), event.primary());
    }
}
