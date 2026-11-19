package com.ssafy.seoulisland.fishing;

import java.util.UUID;

/** 물고기 자랑이 주변에 보내진 뒤 알리는 이벤트 (시연: 같이 다니는 AI 주민이 한마디 함). */
public record FishShown(UUID playerId) {}
