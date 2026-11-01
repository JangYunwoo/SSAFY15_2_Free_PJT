package com.ssafy.seoulisland.vehicle;

import java.util.UUID;

/**
 * 차 소유가 바뀜 · 더는 이전 주인이 탈 수 없음 (거래소 판매 등). 섬이 <b>커밋 뒤에</b> 그 차를 띄운 주민을 다시 확인한다
 * (docs/designs/car-ride-along.md E8 — 운전을 넘겨받아 몰던 친구는 자기 차로 돌아가고, 판 차가 섬에 남아 보이지 않게).
 */
public record VehicleOwnershipChanged(UUID vehicleAssetId) {
}
