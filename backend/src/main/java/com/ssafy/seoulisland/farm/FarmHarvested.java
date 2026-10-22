package com.ssafy.seoulisland.farm;

import java.util.UUID;

/**
 * 수확 한 번 (수확 트랜잭션 안에서 발행). 직업 · 데일리 퀘스트 · 공동 프로젝트가 농사 코드를 고치지 않고 받아 가는 연결 지점이다.
 * 구독은 {@code @TransactionalEventListener(phase = AFTER_COMMIT)}로 한다. 같은 멱등키로 다시 부르면 다시 발행하지 않는다.
 *
 * @param quantity 이번에 받은 일반 작물 수
 * @param rare     희귀 작물도 받았는지
 */
public record FarmHarvested(UUID playerId, UUID farmId, String cropCode, int quantity, boolean rare) {}
