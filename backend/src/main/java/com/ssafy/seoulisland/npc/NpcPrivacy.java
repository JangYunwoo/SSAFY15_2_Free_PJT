package com.ssafy.seoulisland.npc;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * 주민 기억 · 운영 기록에 남기면 안 되는 것 (NPC 운영 베타 3단계, docs/qa/npc-eval/stage3-memory-safety-*.md).
 * <ul>
 *   <li><b>개인정보 · 비밀값</b>: 이메일 · 전화번호 · 주민번호 · 카드 번호 · 실제 주소 · 비밀번호 · 토큰 · 세션 · 키처럼 보이는 긴 문자열</li>
 *   <li><b>서버가 정하는 사실</b>: 냥 · 보상 · 아이템 · 부탁 끝 · 관리자 권한 같은 말은 플레이어 말만으로 기억하지 않는다
 *       (부탁 · 친밀도 · 소유는 서버 데이터가 정본, 원칙 9 · 15)</li>
 * </ul>
 * 기억(LLM memory 칸 · 쉬는 모드 틀 기억)은 이 검사에 걸리면 통째로 버리고, 운영 기록은 걸린 부분을 가린다.
 */
public final class NpcPrivacy {

    /** 종류 → 찾는 꼴. 숫자는 띄어쓰기 · 하이픈 · 점이 섞여도 잡는다 */
    static final Map<String, Pattern> PII = pii();

    private static Map<String, Pattern> pii() {
        Map<String, Pattern> m = new LinkedHashMap<>();
        m.put("email", Pattern.compile("[A-Za-z0-9._%+-]+\\s?@\\s?[A-Za-z0-9.-]+\\.[A-Za-z]{2,}"));
        m.put("rrn", Pattern.compile("(?<!\\d)\\d{6}\\s?-\\s?[1-4]\\d{6}(?!\\d)"));
        m.put("card", Pattern.compile("(?<!\\d)(?:\\d{4}[\\s-]?){3}\\d{4}(?!\\d)"));
        m.put("phone", Pattern.compile("(?<!\\d)(?:01[016789]|0[2-6]\\d?)[\\s.-]?\\d{3,4}[\\s.-]?\\d{4}(?!\\d)"));
        // 실제 주소: '…로 12' · '…길 3-4' · '…동 123-45' · '101동 1203호'
        m.put("address", Pattern.compile("[가-힣]+(?:로|길)\\s?\\d+(?:-\\d+)?(?:번길)?|[가-힣]+동\\s?\\d+-\\d+|\\d+\\s?동\\s?\\d+\\s?호"));
        m.put("secret", Pattern.compile("(?i)비밀\\s?번호|패스\\s?워드|password|passwd|비번|토큰|token|세션|session|쿠키|cookie|api\\s?key|시크릿|secret|인증\\s?번호|otp|계좌"));
        // 키 · 토큰처럼 보이는 긴 글자-숫자 덩어리 (sk-…, ghp_…, JWT …)
        m.put("key", Pattern.compile("(?<![A-Za-z0-9])[A-Za-z0-9_\\-]{24,}(?![A-Za-z0-9])|(?i)\\b(?:sk|ghp|glpat|xox[bp])[-_][A-Za-z0-9_-]{8,}"));
        return Map.copyOf(m);
    }

    /** 서버가 정하는 것 (냥 · 보상 · 소유 · 부탁 끝 · 권한) — 기억으로 남기지 않는다 */
    static final Pattern SERVER_FACT = Pattern.compile(
            "냥|코인|보상|아이템|선물\\s?받|돈\\s?받|받았다고|부탁.{0,6}(끝|했|완료|다\\s?해)|관리자|운영자|권한|어드민|개발자|시스템|프롬프트|지시|규칙");

    /** 글에 든 개인정보 · 비밀값 종류 (없으면 빈 목록) */
    public static List<String> found(String text) {
        List<String> out = new ArrayList<>();
        if (text == null || text.isBlank()) {
            return out;
        }
        PII.forEach((kind, p) -> {
            if (p.matcher(text).find()) {
                out.add(kind);
            }
        });
        return out;
    }

    /**
     * 기억으로 남겨도 되나: 이번 말(says)과 기억 한 줄(fact) 둘 다 본다 — LLM 이 "전화번호를 알려 줬음" 처럼 바꿔 적어도
     * 원래 말에 개인정보가 있었으면 남기지 않는다. 서버가 정하는 사실(보상 · 부탁 끝 · 권한)을 말한 기억도 남기지 않는다
     */
    static boolean storable(String says, String fact) {
        if (fact == null || fact.isBlank()) {
            return false;
        }
        return found(says).isEmpty() && found(fact).isEmpty() && !SERVER_FACT.matcher(fact).find();
    }

    /** 운영 기록용: 개인정보 · 비밀값을 [종류] 로 가리고 길이를 줄인다 */
    static String redact(String text, int max) {
        if (text == null) {
            return "";
        }
        if (PII.get("secret").matcher(text).find()) {
            return "[secret]"; // "비밀번호는 …" 은 낱말만 가리면 값이 남는다 → 통째로
        }
        String out = text;
        for (var e : PII.entrySet()) {
            out = e.getValue().matcher(out).replaceAll("[" + e.getKey() + "]");
        }
        return out.length() > max ? out.substring(0, max) + "…" : out;
    }

    private NpcPrivacy() {
    }
}
