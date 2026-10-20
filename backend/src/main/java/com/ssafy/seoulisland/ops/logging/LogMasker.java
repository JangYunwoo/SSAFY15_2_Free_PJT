package com.ssafy.seoulisland.ops.logging;

import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 로그 출력 직전의 마지막 방어선. 민감한 값을 가린다.
 *
 * <p>1차 방어는 "애초에 적지 않는 것"이다(비밀은 로그 인자로 넘기지 않는다). 그래도 라이브러리
 * 예외 메시지나 실수로 넘긴 객체의 {@code toString()} 에 섞여 들어올 수 있으므로, 평문·JSON
 * 두 출력 모두 이 클래스를 거치게 한다 ({@code logback-spring.xml},
 * {@link LogMaskingJsonCustomizer}).
 *
 * <p>가리는 것
 * <ul>
 *   <li>비밀번호·secret·토큰·키·쿠키·세션 값 ({@code key=value}, {@code key: value}, {@code "key":"value"})</li>
 *   <li>{@code Bearer} 토큰</li>
 *   <li>presigned URL 의 서명·자격 증명 쿼리 ({@code X-Amz-Signature} 등)</li>
 *   <li>{@code data:} URI 와 긴 base64 덩어리 (원본 이미지·파일 바이트)</li>
 *   <li>이메일 주소의 로컬 부분</li>
 * </ul>
 */
public final class LogMasker {

    static final String MASK = "****";

    private record Rule(Pattern pattern, String replacement) {
    }

    private static final List<Rule> RULES = List.of(
            // data:image/png;base64,.... — 원본 이미지가 통째로 찍히는 것을 막는다
            new Rule(Pattern.compile("data:[\\w.+-]+/[\\w.+-]+;base64,[A-Za-z0-9+/=]+"), "data:<omitted>"),
            // 키 이름이 없는 긴 base64 (파일 바이트, 서명 덩어리)
            new Rule(Pattern.compile("[A-Za-z0-9+/]{200,}={0,2}"), "<binary omitted>"),
            // presigned URL 서명·자격 증명
            new Rule(Pattern.compile("(?i)([?&](?:X-Amz-Signature|X-Amz-Credential|X-Amz-Security-Token"
                    + "|Signature|AWSAccessKeyId|Expires-Token)=)[^&\\s\"']+"), "$1" + MASK),
            // Authorization: Bearer xxx
            new Rule(Pattern.compile("(?i)(bearer\\s+)[A-Za-z0-9._~+/=-]+"), "$1" + MASK),
            // password=xx, "secretKey":"xx", X-Worker-Secret: xx, leaseToken=xx, SESSION=xx ...
            new Rule(Pattern.compile("(?i)(\"?\\b(?:[\\w-]*password|passwd|pwd|[\\w-]*secret[\\w-]*|[\\w-]*token"
                    + "|access[_-]?key|api[_-]?key|authorization|credentials?|cookie|set-cookie|session|jsessionid)"
                    + "\"?\\s*[=:]\\s*\"?)(?!\\*{4})[^\\s\",;&}]+"), "$1" + MASK),
            // 이메일: 도메인만 남긴다
            new Rule(Pattern.compile("\\b[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\\.[A-Za-z]{2,})\\b"), MASK + "@$1"));

    private LogMasker() {
    }

    public static String mask(String text) {
        if (text == null || text.isEmpty()) {
            return text;
        }
        String result = text;
        for (Rule rule : RULES) {
            Matcher matcher = rule.pattern().matcher(result);
            if (matcher.find()) {
                result = matcher.replaceAll(rule.replacement());
            }
        }
        return result;
    }
}
