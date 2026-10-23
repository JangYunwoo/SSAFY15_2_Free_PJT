package com.ssafy.seoulisland.island;

import java.util.Map;

/**
 * 섬에 있는 모두에게 보낼 소식 (공지 · 배너 · 점검). 서비스는 발행만 하고
 * {@link IslandBroadcastRelay} 가 <b>커밋된 뒤</b> 보낸다 (롤백된 공지가 화면에 뜨지 않게).
 */
public record IslandBroadcast(Map<String, Object> message) {}
