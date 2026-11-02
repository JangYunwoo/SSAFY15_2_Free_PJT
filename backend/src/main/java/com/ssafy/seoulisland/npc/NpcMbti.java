package com.ssafy.seoulisland.npc;

import java.io.IOException;
import java.io.InputStream;
import java.util.List;
import java.util.Map;
import java.util.Set;

import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.json.JsonMapper;

/**
 * MBTI 규칙표 (설계 ai-npc-world 5장, {@code npc/mbti.json}): 16가지 성격마다 말하는 법 · 사람 만나는 법 · 할 일 고르는 버릇 · 바쁠 때 피하는 말.
 * 주민 파일의 {@code mbti} 가 키다. 말 · 행동 · 바쁨이 모두 이 표 하나를 본다 (주민마다 따로 쓰지 않는다).
 */
final class NpcMbti {

    static final Set<String> TYPES = Set.of("ISTJ", "ISFJ", "INFJ", "INTJ", "ISTP", "ISFP", "INFP", "INTP",
            "ESTP", "ESFP", "ENFP", "ENTP", "ESTJ", "ESFJ", "ENFJ", "ENTJ");

    record Social(double greet, double mutter, String length) {
    }

    record Type(String label, List<String> talk, Social social, String decide, List<String> busy, List<String> busyPolite) {
    }

    record Table(Map<String, Type> types) {
    }

    private static final Map<String, Type> ALL = load();

    private NpcMbti() {
    }

    private static Map<String, Type> load() {
        JsonMapper json = JsonMapper.builder().disable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES).build();
        try (InputStream in = NpcMbti.class.getResourceAsStream("/npc/mbti.json")) {
            if (in == null) {
                throw new IllegalStateException("npc/mbti.json 없음");
            }
            Map<String, Type> types = json.readValue(in, Table.class).types();
            if (!types.keySet().equals(TYPES)) {
                throw new IllegalStateException("npc/mbti.json 은 16가지가 모두 있어야 함: " + types.keySet());
            }
            for (var e : types.entrySet()) {
                Type t = e.getValue();
                if (t.talk() == null || t.talk().isEmpty() || t.busy() == null || t.busy().isEmpty() || t.busyPolite() == null
                        || t.busyPolite().isEmpty() || t.social() == null || t.decide() == null) {
                    throw new IllegalStateException("npc/mbti.json 칸이 모자람: " + e.getKey());
                }
            }
            return Map.copyOf(types);
        } catch (IOException e) {
            throw new IllegalStateException("npc/mbti.json 을 못 읽음", e);
        }
    }

    /** 그 MBTI 의 규칙 (모르는 값 · 없음이면 null) */
    static Type of(String mbti) {
        return mbti == null ? null : ALL.get(mbti.strip().toUpperCase(java.util.Locale.ROOT));
    }

    /** 존댓말 주민인가 (people 의 style 이 "존댓말…" 로 시작) */
    static boolean polite(String style) {
        return style != null && style.startsWith("존댓말");
    }

    /** 바쁠 때 피하는 말 후보 (말씨에 맞게). MBTI 가 없으면 빈 목록 */
    static List<String> busyLines(String mbti, String style) {
        Type t = of(mbti);
        return t == null ? List.of() : polite(style) ? t.busyPolite() : t.busy();
    }

    /** 대화 모드 시스템 프롬프트에 붙는 성격 줄 (MBTI 가 없으면 빈 글). 유형 이름 · 별명은 넣지 않고 행동 문장만 (설계 4-1) */
    static String promptLines(String mbti) {
        Type t = of(mbti);
        if (t == null) {
            return "";
        }
        return "- 너는 이런 사람이야. 이대로 말하고 행동해:\n  " + String.join("\n  ", t.talk());
    }

    /** MBTI 네 글자와 성격 숫자(axes) 부호가 맞나 — 양수 쪽이 E · N · F · P (설계 4-1, 지금 주민 파일과 같은 방향. 0 은 어느 쪽이어도 됨) */
    static boolean matches(String mbti, double ei, double sn, double tf, double jp) {
        if (of(mbti) == null) {
            return false;
        }
        return side(mbti.charAt(0) == 'E', ei) && side(mbti.charAt(1) == 'N', sn) && side(mbti.charAt(2) == 'F', tf) && side(mbti.charAt(3) == 'P', jp);
    }

    private static boolean side(boolean first, double v) {
        return v == 0 || (first ? v > 0 : v < 0);
    }
}
