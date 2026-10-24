package com.ssafy.seoulisland.npc;

import java.io.IOException;
import java.io.InputStream;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import com.fasterxml.jackson.annotation.JsonProperty;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.json.JsonMapper;

/**
 * 주민 데이터 (설계 4-1 · 5-1 · 10-3, {@code resources/npc/people/{code}.json}): 성격 숫자 · 기운 곡선 · 하루 시간표 · 버튼 거절 조건.
 * 코드 대신 이 데이터를 고쳐 주민을 다듬는다 (원칙 5). 계산은 {@link NpcState} 가 한다.
 * 장소 꼬리표(물가 · 먼 곳 …)는 모든 주민 공용이라 {@code npc/world.json} 의 {@code place_tags} 에 둔다.
 */
final class NpcPeople {

    /** MBTI 네 축 (−1 ~ +1, 설계 4-1). ei: E 일수록 + · sn: N 일수록 + · tf: F 일수록 + · jp: P 일수록 + */
    record Axes(double ei, double sn, double tf, double jp) {
    }

    /** 말버릇 (설계 8-3): 낱말 · 쓰는 비율 */
    record Tic(String word, double rate) {
    }

    /**
     * 시간표 칸 하나 (설계 5-1). from · to 는 섬 시계 "HH:mm" ("24:00" 까지), from 이 to 보다 늦으면 자정을 넘는 칸.
     *
     * @param mood  이 칸의 바탕 기분 (설계 4-3 {@code base} 에 더함, 좋아하는 칸 + · 싫어하는 칸 −)
     * @param about LLM 상황 줄에 쓰는 '지금 하는 일' 말
     * @param pick  이 칸에서 고를 작은 행동 id (4단계 {@code activities.json}, 지금은 안 씀)
     */
    record Slot(String slot, String from, String to, String doing, double mood, String about, List<String> pick) {
        int fromMinute() {
            return minute(from);
        }

        int toMinute() {
            return minute(to);
        }

        /** 섬 시계 분(0~1439)이 이 칸 안인가 */
        boolean covers(int minuteOfDay) {
            int a = fromMinute(), b = toMinute();
            return a <= b ? minuteOfDay >= a && minuteOfDay < b : minuteOfDay >= a || minuteOfDay < b;
        }

        static int minute(String hhmm) {
            String[] p = hhmm.split(":");
            return Integer.parseInt(p[0]) * 60 + Integer.parseInt(p[1]);
        }
    }

    /**
     * 거절 조건 (설계 10-3). 모든 칸이 맞아야 거절한다 (없는 칸은 상관없음).
     *
     * @param slot       시간표 칸 이름
     * @param bond_below 친밀도가 이 단계보다 낮으면 (new &lt; known &lt; friend &lt; close)
     * @param action     {@link NpcAction} 이름
     * @param place_tag  같이 갈 명소 · 놀이의 꼬리표 (world.json place_tags)
     * @param chance_by  거절 확률 식 (예: {@code 0.5 - ei/2}). 씨앗 난수로 정한다 — 같은 사람이 같은 칸에 연타해도 같은 결과
     */
    record Cond(List<String> doing, List<String> slot, List<String> time, List<String> mood, List<String> energy,
            String bond_below, List<String> action, List<String> place_tag, String chance_by) {
    }

    /** 거절 조건 하나: 조건 · 고를 노트 주제 ({@code refuse.*}) · 싫은 걸 시킨 것인가 (기분 −0.1, 설계 4-3) */
    record Refuse(@JsonProperty("if") Cond cond, String note, Boolean dislike) {
        boolean disliked() {
            return Boolean.TRUE.equals(dislike);
        }
    }

    /**
     * 주민 한 명.
     *
     * @param base     성격의 바탕 기분 (설계 4-3, 칸의 mood 를 더해 −0.3 ~ +0.3)
     * @param restless 섬 날짜마다 잠을 설칠 확률 (씨앗 난수, 그날 바탕 기분 −0.1)
     * @param energy   기운 곡선 [[섬 시각(시), 기운 0~1] …] — 사이는 직선으로 잇고 24시에서 0시로 돈다
     * @param play     같이 할 수 있는 놀이 id ({@link NpcIntent#GAMES}, 설계 10-3 PLAY 사전조건). 없는 놀이는 {@code refuse.play_no}
     */
    record Person(String code, String home, String mbti, Axes axes, double timid, double pride, List<String> fears, Tic tic,
            double base, double restless, List<List<Double>> energy, List<Slot> day, List<Refuse> refuse, List<String> play) {
        public List<Refuse> refuse() {
            return refuse == null ? List.of() : refuse;
        }

        public List<String> play() {
            return play == null ? List.of() : play;
        }

        public List<String> fears() {
            return fears == null ? List.of() : fears;
        }
    }

    private static final JsonMapper JSON = JsonMapper.builder().enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES).build(); // 데이터 칸 오타를 바로 잡는다
    private static final Map<String, Person> PEOPLE = new LinkedHashMap<>();
    /** 명소 · 놀이 id → 꼬리표 */
    static final Map<String, List<String>> PLACE_TAGS = placeTags();

    static {
        for (String code : NpcNotes.NPCS) {
            PEOPLE.put(code, read("/npc/people/" + code + ".json"));
        }
    }

    private static Person read(String path) {
        try (InputStream in = NpcPeople.class.getResourceAsStream(path)) {
            if (in == null) {
                throw new IllegalStateException("없음: " + path);
            }
            Map<String, Object> raw = JSON.readValue(in, new TypeReference<Map<String, Object>>() { });
            raw.remove("_about");
            return JSON.convertValue(raw, Person.class);
        } catch (IOException e) {
            throw new IllegalStateException("주민 데이터를 읽지 못함: " + path, e);
        }
    }

    private static Map<String, List<String>> placeTags() {
        try (InputStream in = NpcPeople.class.getResourceAsStream("/npc/world.json")) {
            Map<String, Object> world = JSON.readValue(in, new TypeReference<Map<String, Object>>() { });
            Map<String, List<String>> out = new LinkedHashMap<>();
            Object raw = world.get("place_tags");
            if (raw instanceof Map<?, ?> m) {
                m.forEach((k, v) -> {
                    if (!String.valueOf(k).startsWith("_")) {
                        out.put(String.valueOf(k), ((List<?>) v).stream().map(String::valueOf).toList());
                    }
                });
            }
            return out;
        } catch (IOException e) {
            throw new IllegalStateException("npc/world.json 을 읽지 못함", e);
        }
    }

    static Optional<Person> find(String code) {
        return Optional.ofNullable(PEOPLE.get(code));
    }

    static Person of(String code) {
        return find(code).orElseThrow(() -> new IllegalArgumentException("주민 데이터 없음: " + code));
    }

    /** 친밀도 단계 (설계 9장, 낮은 것부터) */
    static final List<String> BONDS = List.of("new", "known", "friend", "close");
    /** 거절 확률 식에 쓸 수 있는 이름 */
    static final Set<String> VARS = Set.of("ei", "sn", "tf", "jp", "timid", "pride", "energy", "mood");

    /**
     * 거절 확률 식 계산 (설계 10-3 {@code chance_by}): 숫자 · 이름({@link #VARS}) · + − × ÷ · 괄호.
     * 데이터 파일 식이라 짧고 단순하다. 모르는 이름이나 모양이 틀리면 예외 (데이터 검사가 잡는다)
     */
    static double eval(String expr, Map<String, Double> vars) {
        Expr e = new Expr(expr.replaceAll("\\s+", ""), vars);
        double v = e.sum();
        if (e.at != e.s.length()) {
            throw new IllegalArgumentException("식 모양이 틀림: " + expr);
        }
        return v;
    }

    private static final class Expr {
        private final String s;
        private final Map<String, Double> vars;
        private int at;

        private Expr(String s, Map<String, Double> vars) {
            this.s = s;
            this.vars = vars;
        }

        double sum() {
            double v = product();
            while (at < s.length() && (s.charAt(at) == '+' || s.charAt(at) == '-')) {
                char op = s.charAt(at++);
                double r = product();
                v = op == '+' ? v + r : v - r;
            }
            return v;
        }

        double product() {
            double v = unary();
            while (at < s.length() && (s.charAt(at) == '*' || s.charAt(at) == '/')) {
                char op = s.charAt(at++);
                double r = unary();
                v = op == '*' ? v * r : v / r;
            }
            return v;
        }

        double unary() {
            if (at < s.length() && s.charAt(at) == '-') {
                at++;
                return -unary();
            }
            if (at < s.length() && s.charAt(at) == '(') {
                at++;
                double v = sum();
                if (at >= s.length() || s.charAt(at) != ')') {
                    throw new IllegalArgumentException("괄호가 안 닫힘: " + s);
                }
                at++;
                return v;
            }
            int start = at;
            if (at < s.length() && Character.isLetter(s.charAt(at))) {
                while (at < s.length() && Character.isLetter(s.charAt(at))) {
                    at++;
                }
                String name = s.substring(start, at);
                Double v = vars.get(name);
                if (v == null) {
                    throw new IllegalArgumentException("모르는 이름: " + name);
                }
                return v;
            }
            while (at < s.length() && (Character.isDigit(s.charAt(at)) || s.charAt(at) == '.')) {
                at++;
            }
            if (start == at) {
                throw new IllegalArgumentException("식 모양이 틀림: " + s);
            }
            return Double.parseDouble(s.substring(start, at));
        }
    }

    private NpcPeople() {
    }
}
