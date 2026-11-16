package com.ssafy.seoulisland.island;

import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

import com.ssafy.seoulisland.customization.CustomizationService.CustomizationChanged;
import com.ssafy.seoulisland.drawnvehicle.DrawnVehicleService.SelectionChanged;
import com.ssafy.seoulisland.vehicle.VehicleAppearanceService.AppearanceChanged;
import com.ssafy.seoulisland.vehicle.VehicleOwnershipChanged;
import com.ssafy.seoulisland.vehiclemodel.VehicleModelService.ModelApplied;

/**
 * 차 외형 저장 · 성능 모델(차종) 적용이 <b>커밋된 뒤</b> 섬에 알린다.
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
        island.appearanceChanged(event.vehicleAssetId(), event.appearanceRevision(), event.primary(), event.wheels(), event.seat(),event.visual(), event.parts());
    }

    /** 성능 모델(차종 · 등급) 적용도 커밋 뒤에만: 롤백된 차종이 다른 주민 화면에 남지 않게 */
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    void onModelApplied(ModelApplied event) {
        island.vehicleModelChanged(event.vehicleAssetId());
    }

    /** 장착 꾸미기(차체색 · 보조색 · 마감) 변경도 커밋 뒤에만: 카드를 DB 로 다시 확인해 보낸다 */
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    void onCustomizationChanged(CustomizationChanged event) {
        island.vehicleModelChanged(event.vehicleAssetId());
    }

    /** 차 판매(소유 바뀜)도 커밋 뒤에만: 판 차가 섬에 남지 않게 · 운전을 넘겨받아 몰던 친구는 자기 차로 (car-ride-along.md E8) */
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    void onOwnershipChanged(VehicleOwnershipChanged event) {
        island.vehicleOwnershipChanged(event.vehicleAssetId());
    }

    /** 그린 탈것 소환 · 해제 · 꾸미기 · 지우기도 커밋 뒤에만: 섬이 DB 로 다시 확인해 모두에게 알린다 */
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    void onDrawnVehicleChanged(SelectionChanged event) {
        island.drawnChanged(event.playerId());
    }
}
