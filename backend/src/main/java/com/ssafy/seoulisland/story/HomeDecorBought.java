package com.ssafy.seoulisland.story;

import java.util.UUID;

/**
 * 냥을 내고 집 꾸미기 아이템을 산 서버 이벤트 (4단계 '집 꾸미기').
 * source = furniture_purchase (가구점 · 가구) | home_decor (논현 홈데코 벽지 · 바닥 · 문 · 계단).
 */
public record HomeDecorBought(UUID playerId, String source, UUID operationId) {}
