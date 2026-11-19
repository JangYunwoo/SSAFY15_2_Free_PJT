package com.ssafy.seoulisland.npc;

import java.io.IOException;
import java.io.InputStream;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import org.springframework.core.io.Resource;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;

import com.fasterxml.jackson.annotation.JsonProperty;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.json.JsonMapper;

/**
 * 주민 데이터 (설계 4-1 · 5-1 · 8장 · 10-3, {@code resources/npc/people/{code}.json}): 이름 · 말씨 · 목소리 · 성격 글 · 고정 예시 ·
 * 성격 숫자 · 말버릇 · 기운 곡선 · 하루 시간표 · 버튼 거절 조건 · 화면 문구.
 * 코드 대신 이 데이터를 고쳐 주민을 다듬는다 (원칙 5). <b>주민은 이 폴더의 파일로 정해진다</b> — 파일 하나 + 노트 폴더를 보태면
 * 코드 변경 없이 주민이 늘어난다 (8단계 끝 기준). 계산은 {@link NpcState} 가 한다.
 * 장소 꼬리표(물가 · 먼 곳 …) · 생활 지점 · 관계표는 모든 주민 공용이라 {@code npc/world.json} 에 둔다.
 */
final class NpcPeople {

    /** MBTI 네 축 (−1 ~ +1, 설계 4-1). ei: E 일수록 + · sn: N 일수록 + · tf: F 일수록 + · jp: P 일수록 + */
    record Axes(double ei, double sn, double tf, double jp) {
    }

    /** 말버릇 (설계 8-3): 낱말 · 쓰는 비율 (대답 중 몇 할에 넣나) · 자리 (end 말끝 · start 말 앞 · any 아무 데나, 없으면 end). 노트도 이 비율로 쓴다 */
    record Tic(String word, double rate, String at) {
    }

    /**
     * 성격 · 말투 정의 (NPC 운영 베타 2단계, docs/designs/npc-life-companion.md). 성격 글(persona)을 줄인 것이 아니라
     * 이름을 가려도 누군지 알게 하는 기준이다: 대화 규칙 한 줄({@link NpcPersonas})과 대사 검사(avoid)에 쓰고,
     * 품질 평가가 주민마다 자주 쓰는 표현이 나오는지 센다.
     *
     * @param traits      핵심 성격 세 개
     * @param likes       관심사 · 좋아하는 것
     * @param dislikes    싫어하는 것
     * @param length      문장 길이 (짧게 · 보통)
     * @param phrases     자주 쓰는 표현 (말버릇 tic 은 따로)
     * @param avoid       이 주민이 절대 안 쓰는 표현 (상담원 말투 · 틀린 말씨). LLM 대사에 나오면 한 번 다시 묻는다
     * @param emotion     감정 표현 방식 한 줄
     * @param callsPlayer 상대를 부르는 방식 한 줄
     * @param role        섬에서 맡은 일 한 줄
     */
    record Traits(List<String> traits, List<String> likes, List<String> dislikes, String length, List<String> phrases,
            List<String> avoid, String emotion, String callsPlayer, String role) {
        public List<String> avoid() {
            return avoid == null ? List.of() : avoid;
        }

        public List<String> phrases() {
            return phrases == null ? List.of() : phrases;
        }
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
     * @param chance_by  거절 확률 식 (예: {@code 0.5 - ei/2}). 씨앗 난수로 정한다 — 같은 사람이 같은 칸에 연타해도 같은 결과.
     *                   결과는 {@link NpcState#CHANCE_CAP} 에서 자른다 (설계 14-2 R2). 늘 거절 · 늘 수락을 정하는 데는 쓰지 않는다 (→ dayoff)
     * @param dayoff     true 면 쉬는 날만 · false 면 일하는 날만 ({@link NpcState#dayOff}, 섬 날짜 이레마다 하루 — 8-2 철이)
     */
    record Cond(List<String> doing, List<String> slot, List<String> time, List<String> mood, List<String> energy,
            String bond_below, List<String> action, List<String> place_tag, String chance_by, Boolean dayoff) {
        /** 시간이 지나면 풀리는 조건인가 (하는 일 · 칸 · 시간대 · 쉬는 날) — 확률이 아니면 대화창이 미리 회색 + 풀리는 시각을 보인다 */
        boolean timed() {
            return doing != null || slot != null || time != null || dayoff != null;
        }
    }

    /**
     * 메인 스토리 역할 (main-story-v2.md 14-4 · 14-6 · 14-8, 성격 파일의 {@code story} 칸). 이 칸이 있는 주민만 스토리 주민이고,
     * 메인 스토리가 진행 중인 플레이어와 말할 때 {@link NpcStory} 가 시스템 · 사용자 줄에 덧붙인다. 주민을 늘리거나 역할을 바꾸는 데 코드를 고치지 않는다.
     *
     * @param role      스토리 역할 줄들 (14-4 원문을 시스템 600자 예산에 맞게 줄인 것)
     * @param topic     이 주민이 묻는 프로필 칸 (예: 레미 hobby). 없으면 null
     * @param knows     이 주민이 아는 프로필 칸 (자기 주제 + 소개한 주민이 전해 준 칸, 14-8). 호칭(nickname)은 모두가 안다
     * @param reactions 주제별 선택지 고정 리액션 (14-6): 칸 → 선택지 코드 → 대사 (TEXT = 직접 입력 대체 · NONE = 말 안 할래)
     */
    record Story(List<String> role, String topic, List<String> knows, Map<String, Map<String, String>> reactions) {
        public List<String> role() {
            return role == null ? List.of() : role;
        }

        public List<String> knows() {
            return knows == null ? List.of() : knows;
        }

        public Map<String, Map<String, String>> reactions() {
            return reactions == null ? Map.of() : reactions;
        }
    }

    /** 거절 조건 하나: 조건 · 고를 노트 주제 ({@code refuse.*}) · 싫은 걸 시킨 것인가 (기분 −0.1, 설계 4-3) */
    record Refuse(@JsonProperty("if") Cond cond, String note, Boolean dislike) {
        boolean disliked() {
            return Boolean.TRUE.equals(dislike);
        }

        /** 확률 거절인가 (처음 같이 하기 · 연속 거절 상한이면 건너뜀, 설계 14-2 9단계) */
        boolean chance() {
            return cond.chance_by() != null;
        }
    }

    /**
     * 주민 한 명.
     *
     * @param name     이름 (대사 · 상황 줄 · 화면 이름표)
     * @param aliases  사람들이 이 주민을 부르는 말 (다른 주민 노트 {@code about_<code>} 의 키워드, {@link NpcNotes})
     * @param style    말씨 (반말 · 존댓말(해요체) …, LLM 규칙)
     * @param persona  성격 글 줄들 (살아온 이야기 · 성격 · 무서운 것 · 관계 · 바람과 걱정 · 말투). 유형 이름(MBTI)은 쓰지 않는다 (설계 4-1)
     * @param examples LLM 고정 예시 (말투 · 감정 고르는 법)
     * @param ui       화면 문구 (대화창 첫마디 · 손님 · 줄 · 쉼 · 못 들음 …, 프런트 llmNpc.js 가 계획표와 같이 받음)
     * @param base    성격의 바탕 기분 (설계 4-3, 칸의 mood 를 더해 −0.3 ~ +0.3)
     * @param restless 섬 날짜마다 잠을 설칠 확률 (씨앗 난수, 그날 바탕 기분 −0.1)
     * @param energy   기운 곡선 [[섬 시각(시), 기운 0~1] …] — 사이는 직선으로 잇고 24시에서 0시로 돈다
     * @param character 성격 · 말투 정의 ({@link Traits}, 없으면 null — 성격 글만 쓴다)
     * @param play     같이 할 수 있는 놀이 id ({@link NpcIntent#GAMES}, 설계 10-3 PLAY 사전조건). 없는 놀이는 {@code refuse.play_no}
     * @param story    메인 스토리 역할 ({@link Story}, main-story-v2.md 14-4 · 14-6 · 14-8). 없으면 스토리 주민이 아니다 (프롬프트 그대로)
     * @param levels   숨겨진 호감도 10단계마다 말투 · 행동 규칙 한 줄 (6인방만, 4번 작업 5단계). 상황 줄 앞 context 에 지금 단계 한 줄만 붙인다
     * @param likes    취향 행동: 동행 장소 · 놀이 id, 또는 의도 {@code praise} (칭찬) · {@code request} (부탁 들어줌) — 맞으면 +5 대신 +6 (6인방만)
     * @param llm      AI(LLM) 대화 주민인가 (6인방만 true, 4번 작업 7단계). 없거나 false 면 늘 쉬는 모드(노트 · 시간표)로만 대답한다
     */
    record Person(String code, String name, List<String> aliases, String style, NpcPersonas.Voice voice, List<String> persona,
            List<NpcPersonas.Example> examples, Map<String, String> ui, String home, String mbti, Axes axes, double timid, double pride,
            List<String> fears, Tic tic, double base, double restless, List<List<Double>> energy, List<Slot> day, List<Refuse> refuse,
            List<String> play, Traits character, Story story, List<String> levels, List<String> likes, Boolean llm) {
        public List<String> aliases() {
            return aliases == null ? List.of() : aliases;
        }

        public List<NpcPersonas.Example> examples() {
            return examples == null ? List.of() : examples;
        }

        public Map<String, String> ui() {
            return ui == null ? Map.of() : ui;
        }

        public List<String> persona() {
            return persona == null ? List.of() : persona;
        }

        public List<Refuse> refuse() {
            return refuse == null ? List.of() : refuse;
        }

        public List<String> play() {
            return play == null ? List.of() : play;
        }

        public List<String> fears() {
            return fears == null ? List.of() : fears;
        }

        public List<String> levels() {
            return levels == null ? List.of() : levels;
        }

        public List<String> likes() {
            return likes == null ? List.of() : likes;
        }

        /** 숨겨진 호감도 단계(0부터)의 말투 규칙 한 줄 (6인방만, 없으면 null) */
        String levelRule(int level) {
            return levels().isEmpty() ? null : levels().get(Math.max(0, Math.min(level, levels().size() - 1)));
        }
    }

    private static final JsonMapper JSON = JsonMapper.builder().enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES).build(); // 데이터 칸 오타를 바로 잡는다
    private static final Map<String, Person> PEOPLE = readAll();
    /** 성격 파일 전체. 고정 위치 주민도 LLM 성격 · 스토리 역할을 여기서 읽는다. */
    static final List<String> PERSONA_CODES = List.copyOf(PEOPLE.keySet());
    /**
     * 섬을 걸어 다니며 노트 · 계획표 · 혼잣말 · 친밀도를 쓰는 주민 code. 보리는 기존 시장·농장 고정 NPC 두 몸을
     * 유지하므로 생활 주민 목록에는 넣지 않고, 두 자리에서 같은 {@code bori} LLM 대화만 연다.
     */
    static final List<String> CODES = PERSONA_CODES.stream().filter(code -> !"bori".equals(code)).toList();
    private static final Map<String, Object> WORLD = readWorld();
    /** 명소 · 놀이 id → 꼬리표 */
    static final Map<String, List<String>> PLACE_TAGS = placeTags();
    /** 생활 지점 (설계 5-2 at): 지점 이름 → { near: [랜드마크, x, z] } — 화면이 계획표와 같이 받아 자리로 바꾼다 (frontend npcLife.js lifeSpot) */
    static final Map<String, Object> SPOTS = section("spots");
    /** 관계표 (설계 8-3): 주민 → 가까운 사이 [{ with, how }] */
    static final Map<String, Object> RELATIONS = section("relations");
    /** 주민 수첩 '알게 된 것' 사실 표 (설계 14-2 10단계): 주민 → [{ id, label, text }] ({@link NpcKnown}) */
    static final Map<String, Object> KNOWN = section("known");

    private static Map<String, Person> readAll() {
        Map<String, Person> out = new LinkedHashMap<>();
        try {
            Resource[] files = new PathMatchingResourcePatternResolver().getResources("classpath*:npc/people/*.json");
            java.util.Arrays.sort(files, java.util.Comparator.comparing(r -> String.valueOf(r.getFilename())));
            for (Resource f : files) {
                String code = String.valueOf(f.getFilename()).replaceFirst("\\.json$", "");
                try (InputStream in = f.getInputStream()) {
                    Map<String, Object> raw = JSON.readValue(in, new TypeReference<Map<String, Object>>() { });
                    raw.remove("_about");
                    stayAwake(raw);
                    Person p = JSON.convertValue(raw, Person.class);
                    if (!code.equals(p.code())) {
                        throw new IllegalStateException("파일 이름과 code 가 다름: " + f.getFilename() + " ≠ " + p.code());
                    }
                    out.put(code, p);
                } catch (RuntimeException e) {
                    throw new IllegalStateException("주민 데이터를 읽지 못함: " + f.getFilename(), e);
                }
            }
        } catch (IOException e) {
            throw new IllegalStateException("주민 데이터를 읽지 못함", e);
        }
        if (out.isEmpty()) {
            throw new IllegalStateException("주민 데이터가 없음: npc/people/*.json");
        }
        return out;
    }

    /**
     * 주민은 잠자지 않는다 (2026-11-19 핫픽스): 시간표의 "sleep" 칸은 바로 앞 칸(보통 저녁 활동)을 그대로 이어 가고,
     * 자는 중이라 거절하던 규칙(if.doing = sleep 만)은 뺀다. 칸 이름 · 시각은 그대로라 다른 일정과 맞물림은 바뀌지 않는다.
     */
    @SuppressWarnings("unchecked")
    static void stayAwake(Map<String, Object> raw) {
        if (raw.get("day") instanceof List<?> day && !day.isEmpty()) {
            List<Object> slots = new java.util.ArrayList<>(day);
            for (int i = 0; i < slots.size(); i++) {
                if (!(slots.get(i) instanceof Map<?, ?> slot) || !"sleep".equals(slot.get("doing"))) continue;
                Map<String, Object> awake = null;
                for (int back = 1; back < slots.size() && awake == null; back++) {
                    if (slots.get(Math.floorMod(i - back, slots.size())) instanceof Map<?, ?> prev && !"sleep".equals(prev.get("doing")))
                        awake = (Map<String, Object>) prev;
                }
                if (awake == null) continue;
                Map<String, Object> copy = new LinkedHashMap<>((Map<String, Object>) slot);
                for (String key : List.of("doing", "mood", "about", "pick")) if (awake.containsKey(key)) copy.put(key, awake.get(key));
                slots.set(i, copy);
            }
            raw.put("day", slots);
        }
        if (raw.get("refuse") instanceof List<?> refuse) {
            raw.put("refuse", refuse.stream().filter(r -> !(r instanceof Map<?, ?> rule && rule.get("if") instanceof Map<?, ?> cond
                    && cond.get("doing") instanceof List<?> doing && !doing.isEmpty() && doing.stream().allMatch("sleep"::equals))).toList());
        }
    }

    private static Map<String, Object> readWorld() {
        try (InputStream in = NpcPeople.class.getResourceAsStream("/npc/world.json")) {
            return JSON.readValue(in, new TypeReference<Map<String, Object>>() { });
        } catch (IOException e) {
            throw new IllegalStateException("npc/world.json 을 읽지 못함", e);
        }
    }

    /** world.json 한 묶음 ({@code _} 로 시작하는 설명 칸은 뺌) */
    private static Map<String, Object> section(String name) {
        Map<String, Object> out = new LinkedHashMap<>();
        if (WORLD.get(name) instanceof Map<?, ?> m) {
            m.forEach((k, v) -> {
                if (!String.valueOf(k).startsWith("_")) {
                    out.put(String.valueOf(k), v);
                }
            });
        }
        return java.util.Collections.unmodifiableMap(out);
    }

    private static Map<String, List<String>> placeTags() {
        Map<String, List<String>> out = new LinkedHashMap<>();
        section("place_tags").forEach((k, v) -> out.put(k, ((List<?>) v).stream().map(String::valueOf).toList()));
        return out;
    }

    /** 이 주민과 가까운 사이 (관계표, 설계 8-3): 상대 code 목록 */
    static List<String> relations(String code) {
        if (!(RELATIONS.get(code) instanceof List<?> list)) {
            return List.of();
        }
        return list.stream().map(o -> o instanceof Map<?, ?> m ? String.valueOf(m.get("with")) : String.valueOf(o)).toList();
    }

    static Optional<Person> find(String code) {
        return Optional.ofNullable(PEOPLE.get(code));
    }

    /** AI 주민 code 들 ({@code "llm": true}). 6인방 전용이던 친밀도 10단계 · 먼저 말 걸기 · 직업 성장이 이 목록 모두에 붙는다 (설계 ai-npc-world S4) */
    static java.util.Set<String> llmCodes() {
        return PEOPLE.values().stream().filter(p -> Boolean.TRUE.equals(p.llm())).map(Person::code)
                .collect(java.util.stream.Collectors.toUnmodifiableSet());
    }

    /** AI(LLM) 대화 주민인가 (4번 작업 7단계): {@code people/{code}.json} 의 {@code "llm": true} (AI 주민 16명). 나머지는 노트 · 시간표만 */
    static boolean llm(String code) {
        Person p = code == null ? null : PEOPLE.get(code);
        return p != null && Boolean.TRUE.equals(p.llm());
    }

    static Person of(String code) {
        return find(code).orElseThrow(() -> new IllegalArgumentException("주민 데이터 없음: " + code));
    }

    /** 친밀도 단계 (설계 9장, 낮은 것부터) */
    static final List<String> BONDS = List.of("new", "known", "friend", "close");
    /** 거절 확률 식에 쓸 수 있는 이름. dayoff: 섬 날짜 이레마다 1 (쉬는 날, 8-2 철이), 아니면 0 */
    static final Set<String> VARS = Set.of("ei", "sn", "tf", "jp", "timid", "pride", "energy", "mood", "dayoff");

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
