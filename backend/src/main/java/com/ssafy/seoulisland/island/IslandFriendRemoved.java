package com.ssafy.seoulisland.island;

import java.util.UUID;

/**
 * 두 회원의 친구 관계가 지워짐 (거절 · 취소 · 끊기).
 *
 * <p>{@link IslandNoticeRelay} 가 <b>커밋된 뒤</b> 섬에 알려, 둘이 같이 타고 있으면 내리게 한다.
 */
public record IslandFriendRemoved(UUID a, UUID b) {}
