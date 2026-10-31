package com.ssafy.seoulisland.island;

import java.util.regex.Pattern;

/**
 * 채팅에 쓴 전화번호 · 계좌번호 같은 긴 숫자를 저장 · 전달 전에 가린다 (docs/chat-history.md "개인정보").
 * 기록 · 신고 증거 · 화면 어디에도 원래 숫자가 남지 않는다. 짧은 숫자(1818, 2024년, 18번 출구)는 그대로.
 */
public final class ChatSensitive {
    public static final String MASK = "[가림]";

    /** 휴대폰 · 지역 번호: 010-1234-5678, 01012345678, 02 123 4567, +82 10-1234-5678 */
    private static final Pattern PHONE = Pattern.compile(
            "(?<!\\d)(?:\\+?82[\\s.-]?0?|0)(?:1[016789]|2|[3-6][1-5])[\\s.-]?\\d{3,4}[\\s.-]?\\d{4}(?!\\d)");
    /** 계좌 · 카드처럼 숫자가 10개 넘게 이어진 것 (사이 띄어쓰기 · - 허용) */
    private static final Pattern LONG_NUMBER = Pattern.compile("(?<!\\d)\\d(?:[\\s.-]?\\d){9,}(?!\\d)");

    private ChatSensitive() {}

    public static String mask(String text) {
        if (text == null || text.isEmpty()) return text;
        String out = PHONE.matcher(text).replaceAll(MASK);
        return LONG_NUMBER.matcher(out).replaceAll(MASK);
    }
}
