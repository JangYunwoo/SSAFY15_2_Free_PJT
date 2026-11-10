package com.ssafy.seoulisland.agent;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Random;
import java.util.regex.Pattern;

import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 에이전트 정체성 (로드맵 15단계, docs/designs/agent-identity.md): 닉네임 · 언어 프로필.
 *
 * <ul>
 *   <li>닉네임 유형: 한국어 이름형 · 한국어 게임형 · 라틴 이름형 · 라틴 게임형 · 섞음(일본어 · 중국어 짧은 이름 포함).
 *       유명인 · 브랜드 · 운영자처럼 보이는 이름 · 욕설은 막고, 대소문자 · 공백 · 비슷한 글자(0/o, 1/l, 키릴 a …)까지 같은 이름으로 본다</li>
 *   <li>언어: locale · 쓸 수 있는 언어 · 기본 언어 · 한국어 수준 · 주 접속 시간대. 외국어 이름이라고 외국인 말투를 과장하지 않는다</li>
 * </ul>
 */
public final class AgentIdentity {

    public static final List<String> LOCALES = List.of("ko-KR", "en-US", "ja-JP", "zh-CN");
    public static final List<String> LANGUAGES = List.of("ko", "en", "ja", "zh");
    public static final List<String> KOREAN_LEVELS = List.of("none", "basic", "conversational", "fluent");
    public static final List<String> NICKNAME_STYLES = List.of("korean_name", "korean_game", "latin_name", "latin_game", "mixed");
    public static final Map<String, String> TIMEZONES = Map.of("ko-KR", "Asia/Seoul", "en-US", "America/Los_Angeles", "ja-JP", "Asia/Tokyo",
            "zh-CN", "Asia/Shanghai");

    /** 게임이 그릴 수 있는 글자: 한글 · 라틴 · 숫자 · 일본 가나 · 한자 · 밑줄/점 */
    static final Pattern DISPLAYABLE = Pattern.compile("^[\\p{IsHangul}A-Za-z0-9\\p{IsHiragana}\\p{IsKatakana}\\p{IsHan}ー_.]{1,8}$");

    /** 유명인 · 브랜드 · 운영자처럼 보이는 이름 · 욕설 (비교 키 기준, 포함되면 막음) */
    static final List<String> BANNED = List.of(
            "운영", "관리자", "어드민", "공식", "admin", "adm1n", "gm", "staff", "moderator", "mod", "system", "official", "support", "dev",
            "スタッフ", "運営", "管理员", "运营", "官方", "客服",
            "삼성", "애플", "카카오", "네이버", "구글", "싸피", "ssafy", "samsung", "apple", "google", "kakao", "naver", "nike", "adidas",
            "nintendo", "sony", "tesla", "pokemon", "mario",
            "bts", "blackpink", "faker", "아이유", "손흥민", "페이커", "jungkook", "lisa", "jennie", "taylor", "elon", "messi", "ronaldo",
            "시발", "씨발", "병신", "개새", "섹스", "fuck", "shit", "bitch", "sex", "nazi", "hitler", "死ね", "傻逼", "fxck", "fuk");

    private static final String[] KO_FIRST = { "하", "도", "새", "봄", "별", "달", "솔", "윤", "다", "라", "미", "은", "초", "나", "결", "온", "서", "재",
            "유", "시", "지", "가", "로", "해" };
    private static final String[] KO_SECOND = { "람", "솔", "비", "아", "율", "린", "결", "담", "봄", "별", "온", "빛", "새", "늘", "찬", "희", "운", "슬",
            "하", "준", "윤", "온", "현", "주" };
    private static final String[] KO_GAME_HEAD = { "낚시", "새벽", "구름", "파도", "번개", "동네", "한강", "밤산책", "느긋", "고요", "말랑", "반짝",
            "졸린", "배고픈", "길치", "초보" };
    private static final String[] KO_GAME_TAIL = { "곰", "여우", "참새", "토끼", "고래", "수달", "냥", "멍", "러", "킹", "장인", "왕" };
    private static final String[] LATIN_HEAD = { "Mi", "Le", "Ka", "No", "Ri", "Sa", "To", "El", "Ju", "Ma", "Ro", "Te", "Lu", "Da", "Ne", "Ha" };
    private static final String[] LATIN_TAIL = { "na", "o", "ro", "ra", "ki", "lia", "ne", "an", "ly", "ven", "mi", "ri", "no", "sa", "len", "ta" };
    private static final String[] LATIN_WORD = { "fox", "tide", "moss", "pixel", "drift", "maple", "comet", "otter", "dusk", "pebble", "breeze",
            "nova", "cloud", "ember", "lark", "reef" };
    private static final String[] JA_NAME = { "ハル", "ソラ", "ユキ", "ミオ", "レン", "ナギ", "カイ", "リコ", "ヒナ", "アオ", "まひる", "こはる", "ゆず", "しずく" };
    private static final String[] ZH_NAME = { "小雨", "阿晨", "星河", "小鹿", "青柠", "木子", "南风", "小满", "一一", "朝雾", "清和", "米粒" };

    private AgentIdentity() {
    }

    /** 대소문자 · 공백 · 기호 · 전각 · 비슷한 문자(숫자 · 키릴 · rn/vv)를 무시한 비교 키 */
    public static String key(String s) {
        if (s == null) return "";
        String t = Normalizer.normalize(s, Normalizer.Form.NFKC).toLowerCase(Locale.ROOT).replaceAll("[\\s_.\\-·]+", "");
        StringBuilder b = new StringBuilder(t.length());
        for (char c : t.toCharArray()) {
            b.append(switch (c) {
                case '0', 'о', 'ο' -> 'o';
                case '1', '|', 'і', 'ı', '!' -> 'l';
                case '3', 'е', 'ε' -> 'e';
                case '4', 'а', 'α', '@' -> 'a';
                case '5', '$', 'ѕ' -> 's';
                case '7' -> 't';
                case '8' -> 'b';
                case 'р', 'ρ' -> 'p';
                case 'с' -> 'c';
                case 'х', 'χ' -> 'x';
                case 'у' -> 'y';
                case 'к', 'κ' -> 'k';
                default -> c;
            });
        }
        return b.toString().replace("rn", "m").replace("vv", "w");
    }

    private static String cap(String w) {
        return w.isEmpty() ? w : Character.toUpperCase(w.charAt(0)) + w.substring(1);
    }

    /** 금칙 · 브랜드 · 운영자 · 유명인 이름이 들어 있으면 그 말 */
    public static String banned(String nickname) {
        String k = key(nickname);
        String digitless = k.replaceAll("[0-9]", "");
        for (String word : BANNED) {
            String w = key(word);
            if (w.length() <= 2 && w.chars().allMatch(ch -> ch < 128)) { // gm · mod 같은 짧은 영문은 단어 전체가 같을 때만
                if (digitless.equals(w) || digitless.startsWith(w + "_") || k.equals(w)) return word;
                continue;
            }
            if (k.contains(w)) return word;
        }
        return null;
    }

    /** 같은 첫 글자 + 같은 끝 글자 이름이 이미 많으면(3개 이상이면서 20% 이상) 쏠림으로 본다 */
    public static boolean overused(String nickname, Collection<String> existing) {
        String k = key(nickname);
        if (k.isEmpty() || existing.isEmpty()) return false;
        int first = k.codePointAt(0), last = k.codePointBefore(k.length());
        long same = existing.stream().map(AgentIdentity::key).filter(x -> !x.isEmpty() && x.codePointAt(0) == first && x.codePointBefore(x.length()) == last).count();
        return same >= 3 && same >= existing.size() * 0.2;
    }

    /** 닉네임 유형 → 닉네임 (locale 은 섞음 유형에서 문자 종류를 고를 때만) */
    public static String nickname(String style, String locale, Random rng) {
        return switch (style) {
            case "korean_game" -> {
                String head = KO_GAME_HEAD[rng.nextInt(KO_GAME_HEAD.length)];
                String tail = KO_GAME_TAIL[rng.nextInt(KO_GAME_TAIL.length)];
                String n = head + tail;
                yield n.length() > 8 ? n.substring(0, 8) : n; // 숫자 꼬리 없음 (겹치면 생성기가 다른 이름을 다시 뽑는다)
            }
            case "latin_name" -> LATIN_HEAD[rng.nextInt(LATIN_HEAD.length)] + LATIN_TAIL[rng.nextInt(LATIN_TAIL.length)];
            case "latin_game" -> {
                String w = LATIN_WORD[rng.nextInt(LATIN_WORD.length)];
                String w2 = LATIN_WORD[rng.nextInt(LATIN_WORD.length)];
                String two = cap(w) + cap(w2);
                // 두 낱말(MossFox)이 8자를 넘으면 한 낱말 + 짧은 꼬리(_k), 숫자 꼬리는 쓰지 않는다
                yield !w.equals(w2) && two.length() <= 8 ? two : (w + "_" + w2.charAt(0)).length() <= 8 ? w + "_" + w2.charAt(0) : w;
            }
            case "mixed" -> switch (locale == null ? "" : locale) {
                case "ja-JP" -> JA_NAME[rng.nextInt(JA_NAME.length)];
                case "zh-CN" -> ZH_NAME[rng.nextInt(ZH_NAME.length)];
                default -> KO_FIRST[rng.nextInt(KO_FIRST.length)] + KO_SECOND[rng.nextInt(KO_SECOND.length)]
                        + LATIN_WORD[rng.nextInt(LATIN_WORD.length)].substring(0, 1).toUpperCase(Locale.ROOT);
            };
            default -> KO_FIRST[rng.nextInt(KO_FIRST.length)] + KO_SECOND[rng.nextInt(KO_SECOND.length)];
        };
    }

    /**
     * 정체성 뽑기: 한국어권 70% · 영어권 12% · 일본어권 10% · 중국어권 8%. 외국어권의 한국어 수준은 없음 · 초급 · 대화 · 유창 고루.
     * 닉네임 유형은 언어권에 맞추되 한국어권도 라틴 게임형 이름을 쓰기도 한다 (사람들처럼)
     */
    public static Map<String, Object> draw(Random rng) {
        return draw(rng, FOREIGN_TARGET);
    }

    /** 작업지시 5번: 외국인(외국어권) 에이전트 목표 비율 — 150명 기준 약 45명 */
    public static final double FOREIGN_TARGET = 0.30;

    /**
     * 지금 비율이 목표보다 낮으면 외국어권을 더, 높으면 덜 뽑는다 (기존 에이전트는 지우지 않고 새로 만드는 쪽으로 맞춤).
     * share: 지금 켜진 카드 중 외국어권 비율 (모르면 목표 그대로)
     */
    public static double foreignChance(Double share) {
        if (share == null) return FOREIGN_TARGET;
        if (share < FOREIGN_TARGET - 0.02) return Math.min(0.8, FOREIGN_TARGET + (FOREIGN_TARGET - share) * 3);
        if (share > FOREIGN_TARGET + 0.05) return 0.1;
        return FOREIGN_TARGET;
    }

    /** foreign: 외국어권을 뽑을 확률. 외국어권 안에서는 영어 40% · 일본어 33% · 중국어 27% (예전 12 : 10 : 8) */
    public static Map<String, Object> draw(Random rng, double foreign) {
        double r = rng.nextDouble();
        double f = rng.nextDouble();
        String locale = r >= foreign ? "ko-KR" : f < 0.4 ? "en-US" : f < 0.733 ? "ja-JP" : "zh-CN";
        String primary = locale.substring(0, 2);
        String level;
        List<String> languages = new ArrayList<>();
        languages.add(primary);
        if ("ko".equals(primary)) {
            level = "fluent";
            if (rng.nextInt(5) == 0) languages.add("en");
        } else {
            double k = rng.nextDouble();
            level = k < 0.3 ? "none" : k < 0.65 ? "basic" : k < 0.9 ? "conversational" : "fluent";
            if (!"none".equals(level)) languages.add("ko");
            if (!"en".equals(primary) && rng.nextInt(3) == 0) languages.add("en");
        }
        String style = switch (primary) {
            case "ko" -> new String[] { "korean_name", "korean_name", "korean_game", "korean_game", "latin_game", "mixed" }[rng.nextInt(6)];
            case "en" -> rng.nextBoolean() ? "latin_name" : "latin_game";
            default -> new String[] { "mixed", "mixed", "latin_name", "latin_game" }[rng.nextInt(4)];
        };
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("locale", locale);
        out.put("chatLanguages", languages);
        out.put("primaryLanguage", primary);
        out.put("koreanLevel", level);
        out.put("nicknameStyle", style);
        out.put("timezone", TIMEZONES.get(locale));
        return out;
    }

    /** 카드의 정체성 칸 검사 · 기본값 (없으면 한국어권 기본) */
    @SuppressWarnings("unchecked")
    public static Map<String, Object> normalize(Map<String, Object> in, String nickname) {
        String locale = String.valueOf(in.getOrDefault("locale", "ko-KR"));
        if (!LOCALES.contains(locale)) throw new ApiProblem(400, "INVALID_CARD", "locale 은 " + LOCALES + " 중 하나입니다.");
        String primary = String.valueOf(in.getOrDefault("primaryLanguage", locale.substring(0, 2)));
        if (!LANGUAGES.contains(primary)) throw new ApiProblem(400, "INVALID_CARD", "primaryLanguage 는 " + LANGUAGES + " 중 하나입니다.");
        List<String> languages = new ArrayList<>();
        Object raw = in.getOrDefault("chatLanguages", List.of(primary));
        if (!(raw instanceof List<?> list) || list.isEmpty() || list.size() > 4) throw new ApiProblem(400, "INVALID_CARD", "chatLanguages 는 1~4개 목록입니다.");
        for (Object o : (List<Object>) raw) {
            String l = String.valueOf(o);
            if (!LANGUAGES.contains(l)) throw new ApiProblem(400, "INVALID_CARD", "모르는 언어: " + l);
            if (!languages.contains(l)) languages.add(l);
        }
        if (!languages.contains(primary)) throw new ApiProblem(400, "CONTRADICTORY_CARD", "기본 언어는 쓸 수 있는 언어 안에 있어야 합니다.");
        String level = String.valueOf(in.getOrDefault("koreanLevel", "ko".equals(primary) ? "fluent" : languages.contains("ko") ? "basic" : "none"));
        if (!KOREAN_LEVELS.contains(level)) throw new ApiProblem(400, "INVALID_CARD", "koreanLevel 은 " + KOREAN_LEVELS + " 중 하나입니다.");
        if ("ko".equals(primary) && !"fluent".equals(level)) throw new ApiProblem(400, "CONTRADICTORY_CARD", "한국어가 기본 언어면 한국어 수준은 fluent 입니다.");
        if (languages.contains("ko") == "none".equals(level)) throw new ApiProblem(400, "CONTRADICTORY_CARD", "한국어를 쓰면 한국어 수준이 none 일 수 없고, 안 쓰면 none 입니다.");
        String style = String.valueOf(in.getOrDefault("nicknameStyle", styleOf(nickname)));
        if (!NICKNAME_STYLES.contains(style)) throw new ApiProblem(400, "INVALID_CARD", "nicknameStyle 은 " + NICKNAME_STYLES + " 중 하나입니다.");
        String timezone = String.valueOf(in.getOrDefault("timezone", TIMEZONES.get(locale)));
        try {
            java.time.ZoneId.of(timezone);
        } catch (RuntimeException e) {
            throw new ApiProblem(400, "INVALID_CARD", "timezone 은 Asia/Seoul 같은 시간대 이름입니다.");
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("locale", locale);
        out.put("chatLanguages", languages);
        out.put("primaryLanguage", primary);
        out.put("koreanLevel", level);
        out.put("nicknameStyle", style);
        out.put("timezone", timezone);
        return out;
    }

    /** 닉네임 글자로 유형 추정 (옛 카드에 nicknameStyle 이 없을 때) */
    static String styleOf(String nickname) {
        if (nickname == null || nickname.isEmpty()) return "korean_name";
        boolean hangul = nickname.codePoints().anyMatch(c -> Character.UnicodeScript.of(c) == Character.UnicodeScript.HANGUL);
        boolean latin = nickname.codePoints().anyMatch(c -> Character.UnicodeScript.of(c) == Character.UnicodeScript.LATIN);
        boolean cjk = nickname.codePoints().anyMatch(c -> {
            Character.UnicodeScript s = Character.UnicodeScript.of(c);
            return s == Character.UnicodeScript.HAN || s == Character.UnicodeScript.HIRAGANA || s == Character.UnicodeScript.KATAKANA;
        });
        if (cjk || (hangul && latin)) return "mixed";
        if (latin) return nickname.matches(".*[0-9_].*") ? "latin_game" : "latin_name";
        return nickname.matches(".*[0-9].*") || nickname.length() >= 4 ? "korean_game" : "korean_name";
    }

    /** 받은 말의 언어 (글자 종류로): ko · ja · zh · en · unknown */
    public static String detect(String text) {
        if (text == null) return "unknown";
        int ko = 0, kana = 0, han = 0, latin = 0;
        for (int c : text.codePoints().toArray()) {
            Character.UnicodeScript s = Character.UnicodeScript.of(c);
            if (s == Character.UnicodeScript.HANGUL) ko++;
            else if (s == Character.UnicodeScript.HIRAGANA || s == Character.UnicodeScript.KATAKANA) kana++;
            else if (s == Character.UnicodeScript.HAN) han++;
            else if (s == Character.UnicodeScript.LATIN) latin++;
        }
        if (ko > 0 && ko >= kana + han) return "ko";
        if (kana > 0) return "ja";
        if (han > 0) return "zh";
        if (latin >= 2) return "en";
        return "unknown";
    }

    /** 답할 언어: 받은 말의 언어를 쓸 수 있으면 그 언어, 모르면(기호 · 이모티콘) 기본 언어, 못 쓰는 언어면 기본 언어로 되묻기 */
    public static Map<String, Object> replyLanguage(String text, List<String> languages, String primary) {
        String detected = detect(text);
        List<String> langs = languages == null || languages.isEmpty() ? List.of("ko") : languages;
        String base = primary != null && langs.contains(primary) ? primary : langs.get(0);
        boolean supported = "unknown".equals(detected) || langs.contains(detected);
        return Map.of("detected", detected, "reply", supported && !"unknown".equals(detected) ? detected : base, "supported", supported);
    }
}
