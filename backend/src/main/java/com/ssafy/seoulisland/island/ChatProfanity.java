package com.ssafy.seoulisland.island;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/** 학습 데이터와 같은 사전. 모델 장애 시에도 명시적인 욕설은 동일하게 처리한다. */
final class ChatProfanity {
    private static final Pattern GAPS = Pattern.compile("[\\p{Z}\\p{P}\\p{Cf}\\s]+");
    private static final String BOUNDARY = "[\\p{L}\\p{M}\\p{N}_]";
    private static final Map<String, Set<String>> TERMS = load();
    private static final Pattern KOREAN = pattern(koreanTerms());
    private static final Pattern WORDS = separatedPattern(TERMS.get("korean-word"), BOUNDARY);
    private static final Pattern LATIN = latinPattern();

    private ChatProfanity() {}

    static boolean contains(String text) {
        String normalized = normalize(text).replaceAll("시발점|시발역|보지(?=[\\p{Z}\\s]*(?:마|말|못|않))", "");
        String compact = GAPS.matcher(normalized).replaceAll("");
        return KOREAN.matcher(compact).find() || WORDS.matcher(normalized).find()
                || LATIN.matcher(normalized).find();
    }

    private static String normalize(String value) {
        // 사전과 입력을 함께 NFKC 처리해 전각 영문과 호환·조합형 초성을 모두 처리한다.
        return Normalizer.normalize(value, Normalizer.Form.NFKC).toLowerCase(Locale.ROOT);
    }

    private static Map<String, Set<String>> load() {
        Map<String, Set<String>> groups = new HashMap<>();
        try (var stream = ChatProfanity.class.getResourceAsStream("/moderation/profanity.txt")) {
            if (stream == null) throw new IllegalStateException("Missing profanity dictionary");
            var reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8));
            String section = null;
            for (String line; (line = reader.readLine()) != null;) {
                line = line.strip();
                if (line.isEmpty() || line.startsWith("#")) continue;
                if (line.startsWith("[") && line.endsWith("]")) {
                    section = line.substring(1, line.length() - 1);
                    groups.putIfAbsent(section, new LinkedHashSet<>());
                } else {
                    if (section == null) throw new IllegalStateException("Dictionary section required");
                    groups.get(section).add(normalize(line));
                }
            }
            for (String required : List.of("korean", "korean-word", "korean-initials", "latin", "latin-word")) {
                if (!groups.containsKey(required) || groups.get(required).isEmpty())
                    throw new IllegalStateException("Empty dictionary section: " + required);
            }
            return groups;
        } catch (java.io.IOException failure) {
            throw new IllegalStateException("Cannot load profanity dictionary", failure);
        }
    }

    private static Set<String> koreanTerms() {
        Set<String> terms = new LinkedHashSet<>(TERMS.get("korean"));
        // word 섹션은 앞의 목록에 중복돼도 단어 경계를 우선한다.
        terms.removeAll(TERMS.get("korean-word"));
        terms.addAll(TERMS.get("korean-initials"));
        return terms;
    }

    private static Pattern pattern(Set<String> terms) {
        return Pattern.compile(terms.stream().map(Pattern::quote).collect(java.util.stream.Collectors.joining("|")));
    }

    private static Pattern latinPattern() {
        Set<String> terms = new LinkedHashSet<>(TERMS.get("latin"));
        terms.addAll(TERMS.get("latin-word"));
        terms.addAll(List.of("fucking", "fucker", "fuckers", "fucked", "motherfuckers", "bitches", "assholes"));
        return separatedPattern(terms, "[\\p{IsLatin}\\p{M}\\p{N}_]");
    }

    private static Pattern separatedPattern(Set<String> terms, String boundary) {
        List<String> alternatives = new ArrayList<>();
        for (String term : terms) {
            // f.u.c.k · f u c k 같은 회피는 허용하되 class, hello, Saturday 등 부분 일치는 제외한다.
            alternatives.add(term.codePoints().mapToObj(cp -> Pattern.quote(new String(Character.toChars(cp))))
                    .collect(java.util.stream.Collectors.joining("[\\p{Z}\\p{P}\\p{Cf}\\s]*")));
        }
        return Pattern.compile("(?<!" + boundary + ")(?:" + String.join("|", alternatives) + ")(?!" + boundary + ")");
    }
}
