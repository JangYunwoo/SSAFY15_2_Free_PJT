package com.ssafy.seoulisland.island;

import java.util.Map;
import java.util.UUID;

/**
 * 한 회원에게만 보낼 섬 소식 (친구 신청 · 1:1 메시지 · 메일 { t:friend | dm | mail, ... }).
 *
 * <p>서비스는 이 이벤트를 발행만 하고, {@link IslandNoticeRelay} 가 <b>커밋된 뒤</b> 섬으로 보낸다.
 */
public record IslandNotice(UUID to, Map<String, Object> message) {}
