package com.ssafy.seoulisland.story;

import java.util.UUID;

/** 내가 가진 집 공간에 들어간 서버 이벤트 (6단계 '내 집으로 돌아가기'). */
public record HomeEntered(UUID playerId, UUID spaceId) {}
