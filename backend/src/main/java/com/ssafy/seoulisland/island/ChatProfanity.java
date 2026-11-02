package com.ssafy.seoulisland.island;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/** 로컬 사전 기반 채팅 검열. 원문을 로그에 남기지 않는다. */
final class ChatProfanity {
    /** 글자 사이에 끼운 띄어쓰기 · 기호 · 이모지 · 결합 문자 · 숫자 (최대 12자) */
    private static final String GAP = "[\\p{Z}\\p{P}\\p{S}\\p{M}\\p{Cf}\\s\\p{N}]{0,12}";
    private static final String KOREAN_BOUNDARY = "[\\p{L}\\p{M}\\p{N}_]";
    private static final String LATIN_BOUNDARY = "[\\p{IsLatin}\\p{M}\\p{N}_]";
    private static final Map<String, Set<String>> TERMS = load();
    private static final Pattern KOREAN = separatedPattern(koreanTerms(), null);
    private static final Pattern WORDS = separatedPattern(TERMS.get("korean-word"), KOREAN_BOUNDARY);
    private static final Pattern LATIN = latinPattern();
    private static final Pattern KOREAN_EXCEPTIONS = separatedPattern(Set.of("시발점", "시발역", "시바견", "시바이누", "시바개"), null);
    private static final Pattern BOJI_EXCEPTIONS = Pattern.compile(
            separated("보지") + "[\\p{Z}\\p{Cf}\\s]{0,12}(?:마|말|못|않)");
    /** "서울시 발전", "수박씨 발라" 처럼 앞 낱말에 붙은 시/씨 + 띄어쓰기 + 발로 시작하는 낱말 (오탐 예외) */
    private static final Pattern CITY_EXCEPTIONS = Pattern.compile(
            "(?<=[가-힣])[시씨][\\p{Z}\\s]+발(?:전|표|견|생|급|송|행|달|명|사|음|레|라|아|휘|효|굴|언|족|매|열|간|단|령|부|각|병|산|육|주|진|차|판|상|작)");

    private ChatProfanity() {}

    record Result(boolean abusive, String censored) {}

    static boolean contains(String text) {
        return censor(text).abusive();
    }

    static Result censor(String text) {
        if (text == null || text.isEmpty()) return new Result(false, text);
        Prepared prepared = prepare(text);
        List<Range> exceptions = new ArrayList<>();
        collect(KOREAN_EXCEPTIONS, prepared.normalized(), exceptions);
        collect(BOJI_EXCEPTIONS, prepared.normalized(), exceptions);
        collect(CITY_EXCEPTIONS, prepared.normalized(), exceptions);

        List<Range> matches = new ArrayList<>();
        collectAllowed(KOREAN, prepared.normalized(), exceptions, matches);
        collectAllowed(WORDS, prepared.normalized(), exceptions, matches);
        collectAllowed(LATIN, prepared.normalized(), exceptions, matches);
        if (matches.isEmpty()) return new Result(false, text);
        if (!prepared.mappingSafe()) return new Result(true, "**");

        List<Range> source = matches.stream()
                .map(r -> new Range(prepared.sourceStart(r.start()), prepared.sourceEnd(r.end())))
                .sorted(Comparator.comparingInt(Range::start)).toList();
        List<Range> merged = new ArrayList<>();
        for (Range range : source) {
            if (merged.isEmpty() || range.start() > merged.getLast().end()) {
                merged.add(range);
            } else {
                Range last = merged.removeLast();
                merged.add(new Range(last.start(), Math.max(last.end(), range.end())));
            }
        }
        StringBuilder out = new StringBuilder(text.length());
        int cursor = 0;
        for (Range range : merged) {
            out.append(text, cursor, range.start()).append("**");
            cursor = range.end();
        }
        out.append(text, cursor, text.length());
        return new Result(true, out.toString());
    }

    private static void collect(Pattern pattern, String text, List<Range> out) {
        var matcher = pattern.matcher(text);
        while (matcher.find()) out.add(new Range(matcher.start(), matcher.end()));
    }

    private static void collectAllowed(Pattern pattern, String text, List<Range> exceptions, List<Range> out) {
        var matcher = pattern.matcher(text);
        while (matcher.find()) {
            Range candidate = new Range(matcher.start(), matcher.end());
            if (exceptions.stream().noneMatch(candidate::overlaps)) out.add(candidate);
        }
    }

    private static Prepared prepare(String source) {
        String normalized = normalizeTerm(source);
        List<Integer> starts = new ArrayList<>();
        List<Integer> ends = new ArrayList<>();
        boolean safe = true;
        String previous = "";
        for (int offset = 0; offset < source.length();) {
            int cp = source.codePointAt(offset);
            int next = offset + Character.charCount(cp);
            String prefix = normalizeTerm(source.substring(0, next));
            if (!prefix.startsWith(previous)) {
                safe = false;
            }
            int added = prefix.startsWith(previous) ? prefix.length() - previous.length() : 0;
            for (int i = 0; i < added; i++) {
                starts.add(offset);
                ends.add(next);
            }
            previous = prefix;
            offset = next;
        }
        if (!previous.equals(normalized) || starts.size() != normalized.length()) safe = false;
        return new Prepared(normalized, starts, ends, safe);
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
                    groups.get(section).add(normalizeTerm(line));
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

    private static String normalizeTerm(String value) {
        String n = Normalizer.normalize(composeJamo(value), Normalizer.Form.NFKC).toLowerCase(Locale.ROOT);
        return squeezeLatin(dropVowelEcho(n));
    }

    private static final String COMPAT_CHO = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";
    /** 초성 순서 → 받침 번호 (ㄸ · ㅃ · ㅉ 은 받침 없음) */
    private static final int[] CHO_TO_JONG = {1, 2, 4, 7, -1, 8, 16, 17, -1, 19, 20, 21, 22, -1, 23, 24, 25, 26, 27};

    /** 자모를 떼어 쓴 우회 ("ㅂㅕㅇㅅㅣㄴ") 를 글자로 모은다. 모음 없는 자음 묶음("ㅅㅂ")은 그대로 둔다 */
    private static String composeJamo(String value) {
        StringBuilder out = new StringBuilder(value.length());
        int i = 0;
        while (i < value.length()) {
            int cho = COMPAT_CHO.indexOf(value.charAt(i));
            int vowel = i + 1 < value.length() ? compatVowel(value.charAt(i + 1)) : -1;
            if (cho < 0 || vowel < 0) {
                out.append(value.charAt(i++));
                continue;
            }
            int jong = 0;
            int used = 2;
            if (i + 2 < value.length()) {
                int finalCho = COMPAT_CHO.indexOf(value.charAt(i + 2));
                boolean nextIsVowel = i + 3 < value.length() && compatVowel(value.charAt(i + 3)) >= 0;
                if (finalCho >= 0 && !nextIsVowel && CHO_TO_JONG[finalCho] > 0) {
                    jong = CHO_TO_JONG[finalCho];
                    used = 3;
                }
            }
            out.append((char) (0xAC00 + (cho * 21 + vowel) * 28 + jong));
            i += used;
        }
        return out.toString();
    }

    private static int compatVowel(char c) {
        return c >= 'ㅏ' && c <= 'ㅣ' ? c - 'ㅏ' : -1;
    }

    /** 모음 늘이기 ("시이이발", "씨바알", "개애새끼") 를 접는다: 받침 없는 글자 뒤 같은 모음의 ㅇ 글자 */
    private static String dropVowelEcho(String value) {
        StringBuilder out = new StringBuilder(value.length());
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            int last = out.length() - 1;
            if (last >= 0 && syllable(c) && syllable(out.charAt(last))) {
                int prev = out.charAt(last) - 0xAC00;
                int cur = c - 0xAC00;
                boolean echo = cur / 588 == 11 && prev % 28 == 0 && (prev / 28) % 21 == (cur / 28) % 21;
                if (echo) {
                    if (cur % 28 != 0) out.setCharAt(last, (char) (0xAC00 + prev + cur % 28));
                    continue;
                }
            }
            out.append(c);
        }
        return out.toString();
    }

    private static boolean syllable(char c) {
        return c >= 0xAC00 && c <= 0xD7A3;
    }

    /** 영문 같은 글자 3번 이상 ("fuuuck") 은 하나로 */
    private static String squeezeLatin(String value) {
        StringBuilder out = new StringBuilder(value.length());
        for (int i = 0; i < value.length();) {
            char c = value.charAt(i);
            int j = i;
            while (j < value.length() && value.charAt(j) == c) j++;
            if (c >= 'a' && c <= 'z' && j - i >= 3) out.append(c);
            else out.append(value, i, j);
            i = j;
        }
        return out.toString();
    }

    private static Set<String> koreanTerms() {
        Set<String> terms = new LinkedHashSet<>(TERMS.get("korean"));
        terms.removeAll(TERMS.get("korean-word"));
        terms.addAll(TERMS.get("korean-initials"));
        return terms;
    }

    private static Pattern latinPattern() {
        Set<String> terms = new LinkedHashSet<>(TERMS.get("latin"));
        terms.addAll(TERMS.get("latin-word"));
        terms.addAll(List.of("fucking", "fucker", "fuckers", "fucked", "motherfuckers", "bitches", "assholes"));
        return separatedPattern(terms, LATIN_BOUNDARY);
    }

    private static Pattern separatedPattern(Set<String> terms, String boundary) {
        String alternatives = terms.stream()
                .sorted(Comparator.comparingInt((String term) -> term.codePointCount(0, term.length())).reversed())
                .map(ChatProfanity::separated)
                .collect(java.util.stream.Collectors.joining("|"));
        String body = "(?:" + alternatives + ")";
        return boundary == null ? Pattern.compile(body)
                : Pattern.compile("(?<!" + boundary + ")" + body + "(?!" + boundary + ")");
    }

    private static String separated(String term) {
        return term.codePoints().mapToObj(cp -> Pattern.quote(new String(Character.toChars(cp))))
                .collect(java.util.stream.Collectors.joining(GAP));
    }

    private record Range(int start, int end) {
        boolean overlaps(Range other) { return start < other.end && other.start < end; }
    }

    private record Prepared(String normalized, List<Integer> starts, List<Integer> ends, boolean mappingSafe) {
        int sourceStart(int normalizedStart) { return starts.get(normalizedStart); }
        int sourceEnd(int normalizedEnd) { return ends.get(normalizedEnd - 1); }
    }
}
