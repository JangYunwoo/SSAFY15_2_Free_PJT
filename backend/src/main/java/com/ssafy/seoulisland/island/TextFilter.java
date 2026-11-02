package com.ssafy.seoulisland.island;

/** 섬 채팅과 같은 사전으로 다른 기능의 글(방명록 등)을 가린다. 원문을 로그에 남기지 않는다. */
public final class TextFilter {
    private TextFilter() {}

    /** 욕설을 ** 로 가린 글 (없으면 그대로) */
    public static String censor(String text) {
        return ChatProfanity.censor(text).censored();
    }
}
