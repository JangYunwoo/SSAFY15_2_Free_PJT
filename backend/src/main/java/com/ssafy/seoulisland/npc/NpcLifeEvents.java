package com.ssafy.seoulisland.npc;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 쉬는 모드 기억 (설계 14-2 10단계 R5): 플레이어가 말한 중요한 일을 규칙으로 잡아 LLM 없이 정해진 틀로 기억 한 줄을 남긴다.
 * <ul>
 *   <li>잡는 일 ({@link #KINDS}): 생일 · 시험 · 면접 · 아픔 · 이사 · 기쁜 일 + 날짜 말 (오늘 · 내일 · 다음 주 …)</li>
 *   <li>기억 한 줄: "내일 시험이 있다고 했음" — 대화 모드 LLM 이 남기는 기억과 같은 꼴 · 같은 {@code npc_memories} (대화 모드 상황 줄에도 그대로 보임)</li>
 *   <li>다음 만남 인사: 가장 최근의 '아직 안 물어본' 일 → 노트 조건 {@code memo: exam} ("시험은 어땠어?"). 물어본 뒤엔 "시험 어땠는지 물어봤음" 을 남겨
 *       같은 일을 또 묻지 않는다</li>
 * </ul>
 */
final class NpcLifeEvents {

    /** 사건 종류 (노트 조건 memo · event 값) */
    static final String BIRTHDAY = "birthday", EXAM = "exam", INTERVIEW = "interview", SICK = "sick", MOVING = "moving", GOOD_NEWS = "good_news";
    static final List<String> KINDS = List.of(BIRTHDAY, EXAM, INTERVIEW, SICK, MOVING, GOOD_NEWS);

    /** 잡은 일: kind 종류 · when 날짜 말 (없으면 빈 문자열) */
    record Event(String kind, String when) {
        /** 기억 한 줄 ("내일 시험이 있다고 했음") */
        String memory() {
            return (when.isEmpty() ? "" : when + " ") + PHRASE.get(kind) + "고 했음";
        }
    }

    /** 종류 → 기억 틀 (뒤에 "고 했음"). 대화 모드 LLM 기억("내일 시험이 있다고 했음")도 같은 꼴이면 같은 일로 본다 */
    private static final Map<String, String> PHRASE = Map.of(
            BIRTHDAY, "생일이라", EXAM, "시험이 있다", INTERVIEW, "면접이 있다", SICK, "몸이 아프다", MOVING, "이사 간다", GOOD_NEWS, "좋은 일이 있었다");
    /** 종류 → 물어본 뒤 남기는 말의 앞 ("시험 어땠는지 물어봤음") */
    private static final Map<String, String> ASKED = Map.of(
            BIRTHDAY, "생일 잘 보냈는지", EXAM, "시험 어땠는지", INTERVIEW, "면접 어땠는지", SICK, "몸은 괜찮은지", MOVING, "이사 잘 했는지", GOOD_NEWS, "좋은 일 얘기");

    /** 날짜 말 (띄어쓰기를 지운 말에서) → 기억에 쓸 꼴 */
    private static final Map<String, String> WHEN = new LinkedHashMap<>();

    static {
        WHEN.put("다음주", "다음 주");
        WHEN.put("이번주", "이번 주");
        WHEN.put("다음달", "다음 달");
        WHEN.put("이번달", "이번 달");
        WHEN.put("주말", "주말에");
        WHEN.put("모레", "모레");
        WHEN.put("내일", "내일");
        WHEN.put("오늘", "오늘");
        WHEN.put("어제", "어제");
    }

    private static final Pattern WHEN_WORDS = Pattern.compile(String.join("|", WHEN.keySet()));

    /** 종류별 말 (띄어쓰기를 지운 말에서 찾는다). 앞에 있는 것부터 본다: "시험 붙었어" 는 기쁜 일 */
    private static final Map<String, Pattern> WORDS = new LinkedHashMap<>();
    /** 시험 · 면접을 망침 → 기억 대신 위로 노트 (exam_bad) */
    private static final Pattern BAD_RESULT = Pattern.compile("망쳤|망했|못봤|떨어졌|떨어짐|낙방");
    /** 상대(주민)에게 묻는 말 ("너 생일 언제야?" · "어디 아파?") — 생일 · 아픔은 잡지 않는다 */
    private static final Pattern ABOUT_YOU = Pattern.compile("너|네생일|니생일|당신|언제야|언제예요");

    static {
        WORDS.put(GOOD_NEWS, Pattern.compile("합격|붙었|통과했|승진|해냈|좋은일있|좋은일생|좋은소식|기쁜일|기쁜소식|당첨됐|상받았|일등했|1등했"));
        WORDS.put(BIRTHDAY, Pattern.compile("(내|제|나)생일|생일이(야|에요|예요|거든|라서|었|다)|생일인데|생일이니"));
        WORDS.put(INTERVIEW, Pattern.compile("면접"));
        WORDS.put(EXAM, Pattern.compile("시험(?!장)|수능|중간고사|기말고사|모의고사|자격증"));
        WORDS.put(MOVING, Pattern.compile("이사(가|간|갈|해|하|했|와|왔|온|준비|날)"));
        WORDS.put(SICK, Pattern.compile("아파(?!트)|아프|감기|몸살|열나|열이나|배탈|다쳤|병원가"));
    }

    /** 플레이어 말에서 중요한 일 (없으면 null). said: 줄임말을 푼 말 */
    static Event detect(String said) {
        String flat = said.replaceAll("\s+", "");
        boolean question = said.strip().endsWith("?");
        for (var e : WORDS.entrySet()) {
            if (!e.getValue().matcher(flat).find()) {
                continue;
            }
            String kind = e.getKey();
            if ((EXAM.equals(kind) || INTERVIEW.equals(kind)) && BAD_RESULT.matcher(flat).find()) {
                return null;
            }
            if ((BIRTHDAY.equals(kind) || SICK.equals(kind)) && (question || ABOUT_YOU.matcher(flat).find())) {
                return null;
            }
            return new Event(kind, when(flat));
        }
        return null;
    }

    /** 날짜 말 (먼저 나온 것). 없으면 빈 문자열 */
    static String when(String flat) {
        Matcher m = WHEN_WORDS.matcher(flat);
        return m.find() ? WHEN.get(m.group()) : "";
    }

    /** 이 기억 한 줄이 어떤 일인가 (틀과 같은 꼴일 때만, 아니면 null) */
    static String kindOf(String fact) {
        for (var e : PHRASE.entrySet()) {
            if (fact != null && fact.endsWith(e.getValue() + "고 했음")) {
                return e.getKey();
            }
        }
        return null;
    }

    /** 물어본 뒤 남기는 한 줄 ("시험 어땠는지 물어봤음") */
    static String asked(String kind) {
        return ASKED.get(kind) + " 물어봤음";
    }

    /** 가장 최근의 아직 안 물어본 일 (기억은 오래된 것부터). 없으면 null */
    static String pending(List<String> facts) {
        for (int i = facts.size() - 1; i >= 0; i--) {
            String f = facts.get(i);
            String kind = kindOf(f);
            if (kind != null) {
                return kind;
            }
            if (ASKED.values().stream().anyMatch(a -> f.equals(a + " 물어봤음"))) {
                return null; // 가장 최근 일은 이미 물어봄
            }
        }
        return null;
    }

    private NpcLifeEvents() {
    }
}
