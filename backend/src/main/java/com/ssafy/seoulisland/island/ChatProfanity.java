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
    private static final String GAP = "[\\p{Z}\\p{P}\\p{Cf}\\s\\p{N}]{0,12}";
    private static final String KOREAN_BOUNDARY = "[\\p{L}\\p{M}\\p{N}_]";
    private static final String LATIN_BOUNDARY = "[\\p{IsLatin}\\p{M}\\p{N}_]";
    private static final Map<String, Set<String>> TERMS = load();
    private static final Pattern KOREAN = separatedPattern(koreanTerms(), null);
    private static final Pattern WORDS = separatedPattern(TERMS.get("korean-word"), KOREAN_BOUNDARY);
    private static final Pattern LATIN = latinPattern();
    private static final Pattern KOREAN_EXCEPTIONS = separatedPattern(Set.of("시발점", "시발역", "시바견", "시바이누", "시바개"), null);
    private static final Pattern BOJI_EXCEPTIONS = Pattern.compile(
            separated("보지") + "[\\p{Z}\\p{Cf}\\s]{0,12}(?:마|말|못|않)");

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
        return Normalizer.normalize(value, Normalizer.Form.NFKC).toLowerCase(Locale.ROOT);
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
