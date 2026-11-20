package com.ssafy.seoulisland.agent;

/**
 * 발표용으로만 고정 동행을 허용하는 작은 경계 규칙.
 * 화면에서 이름을 흉내 내거나 API를 직접 호출해도 이 규칙을 통과한 계정만 시작할 수 있다.
 */
public final class ScriptedCompanionPolicy {
    static final String PRESENTER_NICKNAME="다영캉";
    public static final String NAHYUN_LOGIN_ID="agent877585f65383";

    private ScriptedCompanionPolicy() {}

    public static boolean isPresenter(String nickname) {
        return PRESENTER_NICKNAME.equals(nickname);
    }
}
