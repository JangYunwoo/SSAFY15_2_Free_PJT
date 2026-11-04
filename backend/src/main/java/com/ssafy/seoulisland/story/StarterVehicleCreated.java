package com.ssafy.seoulisland.story;

import java.util.UUID;

/** 정면 · 측면으로 저장된 2단계 첫 자동차의 서버 이벤트. */
public record StarterVehicleCreated(UUID playerId, UUID drawnVehicleId) {}
