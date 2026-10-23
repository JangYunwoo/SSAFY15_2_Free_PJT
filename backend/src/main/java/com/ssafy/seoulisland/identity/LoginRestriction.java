package com.ssafy.seoulisland.identity;

import java.util.UUID;

/** 비밀번호가 맞아도 로그인을 막아야 하는지 (이용 정지). 막아야 하면 예외를 던진다. */
public interface LoginRestriction {

    void check(UUID playerId);
}
