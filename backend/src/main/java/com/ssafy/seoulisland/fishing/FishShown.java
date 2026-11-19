package com.ssafy.seoulisland.fishing;

import java.util.UUID;

/** 물고기 자랑이 주변에 보내진 뒤 알리는 이벤트 (시연: 같이 다니는 AI 주민이 한마디 함 · 나현은 자기 물고기를 자랑). fishId 로 같은 자랑의 재전달을 가린다. */
public record FishShown(UUID playerId, UUID fishId) {}
