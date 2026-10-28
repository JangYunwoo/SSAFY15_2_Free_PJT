package com.ssafy.seoulisland.island;

import java.text.Normalizer;
import java.util.regex.Pattern;

/** Laya가 짧은 한국어 욕설을 놓치는 경우의 보정. 정상 단어와 영문 부분 일치는 제외한다. */
final class ChatProfanity {
    private static final Pattern GAPS = Pattern.compile("[\\p{Z}\\p{P}\\p{Cf}\\s]+");
    private static final Pattern KOREAN = Pattern.compile("씨발|시발|씨팔|시팔|개새끼|개세끼|병신|븅신|좆|존나|지랄|ㅅㅂ|ㅆㅂ|ㅂㅅ|ㅈㄹ");
    private static final Pattern ENGLISH = Pattern.compile(
            "(?i)(?<![a-z])(fuck(?:ing|er|ers|ed)?|motherfuckers?|shit|bullshit|bitch(?:es)?|assholes?)(?![a-z])");

    private ChatProfanity() {}

    static boolean contains(String text) {
        // NFC는 초성 ㅅㅂ을 보존한다. NFKC는 호환 자모를 바꿔 초성 검사를 놓칠 수 있다.
        String normalized = Normalizer.normalize(text, Normalizer.Form.NFC);
        String compact = GAPS.matcher(normalized).replaceAll("")
                .replace("시발점", "").replace("시발역", "");
        return KOREAN.matcher(compact).find() || ENGLISH.matcher(normalized).find();
    }
}
