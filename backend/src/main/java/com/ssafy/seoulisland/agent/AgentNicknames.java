package com.ssafy.seoulisland.agent;

import java.util.ArrayList;
import java.util.Collection;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Random;
import java.util.Set;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * 에이전트 닉네임 후보 만들기 · 검사 (2026-11-07).
 *
 * <p>실제 유저 닉네임을 배우거나 베끼지 않는다. 미리 정한 낱말(꾸밈말 · 사물 · 동물 · 놀이 말)만 이어 붙여
 * "졸린고등어" · "한강낚시꾼" 같은 한국 게임식 이름을 만든다. 숫자 꼬리는 붙이지 않는다 (2026-11-07 터미널 2: 겹치면 다른 후보를 다시 뽑는다). 만든 이름(그리고 관리자가 직접 적은 이름)은 저장 전에
 * {@link #problem} 으로 검사한다:
 * <ul>
 *   <li>욕설 · 관리자/운영자 사칭 · 브랜드 · 유명인 ({@link AgentIdentity#banned} + 여기 추가 목록)</li>
 *   <li>있는 닉네임과 같은 이름 (대소문자 · 공백 · 비슷한 글자 무시)</li>
 *   <li>숫자만 다른 이름 (바다 · 바다11 · 1바다)</li>
 *   <li>한 글자만 다른 비슷한 이름 (숫자 뺀 이름이 3글자 이상일 때, 편집 거리 1 이하)</li>
 * </ul>
 */
@Component
public class AgentNicknames {

    /** {@link AgentIdentity#BANNED} 에 없는 욕설 · 사칭 낱말 (비교 키 기준 포함 검사) */
    static final List<String> EXTRA_BANNED = List.of("매니저", "manager", "개발자", "운영진", "관리인", "공지", "notice", "master", "마스터",
            "고객센터", "도우미", "새끼", "좆", "존나", "지랄", "미친놈", "미친년", "니애미", "느금", "애미", "엠창", "꺼져", "닥쳐", "ㅅㅂ", "ㅂㅅ",
            "ㅈㄴ", "18놈", "썅", "등신", "찐따", "장애인", "한남", "김치녀", "일베");

    private static final String[] MOOD = { "졸린", "배고픈", "말랑", "느긋한", "반짝", "수줍은", "용감한", "엉뚱한", "부지런한", "포근한", "새벽",
            "한밤", "동네", "초보", "고수", "몽글", "단단한", "심심한", "행복한", "조용한", "씩씩한", "뚝딱", "빙글", "꾸벅" };
    private static final String[] THING = { "고등어", "수달", "참새", "고래", "펭귄", "다람쥐", "너구리", "판다", "오리", "두더지", "해파리", "문어",
            "호랑이", "곰돌", "토끼", "부엉이", "감자", "고구마", "만두", "떡볶이", "붕어빵", "호떡", "라면", "김밥", "모찌", "구름", "파도", "별똥별",
            "솜사탕", "도토리", "미역", "새우깡" };
    private static final String[] PLACE = { "한강", "남산", "여의도", "잠실", "망원", "성수", "노량진", "반포", "뚝섬", "서울숲", "광장", "골목" };
    private static final String[] ROLE = { "낚시꾼", "산책러", "농부", "요리사", "탐험가", "여행자", "수집가", "레이서", "주민", "단골", "장인",
            "꿈나무", "지킴이", "러버" };

    private final JdbcClient db;

    public AgentNicknames(JdbcClient db) {
        this.db = db;
    }

    /** 낱말 조합 하나 (검사 전). 1~8글자, 숫자 꼬리 없음 */
    static String draw(Random rng) {
        String name = switch (rng.nextInt(4)) {
            case 0 -> pick(MOOD, rng) + pick(THING, rng);
            case 1 -> pick(PLACE, rng) + pick(ROLE, rng);
            case 2 -> pick(THING, rng) + pick(ROLE, rng);
            default -> pick(MOOD, rng) + pick(ROLE, rng);
        };
        if (name.length() > 8) return null;
        return name;
    }

    private static String pick(String[] words, Random rng) {
        return words[rng.nextInt(words.length)];
    }

    /** 숫자를 모두 뺀 비교 키 (숫자만 다른 이름을 같은 이름으로 본다) */
    static String core(String nickname) {
        return AgentIdentity.key(nickname == null ? "" : nickname.replaceAll("[0-9０-９]", ""));
    }

    /** 욕설 · 사칭이면 막힌 낱말, 아니면 null */
    static String bannedWord(String nickname) {
        String hit = AgentIdentity.banned(nickname);
        if (hit == null) hit = AgentIdentity.banned(nickname.replaceAll("[0-9０-９]", "")); // 시1발 · 운영2자
        if (hit != null) return hit;
        String k = AgentIdentity.key(nickname), c = core(nickname);
        for (String w : EXTRA_BANNED) {
            String wk = AgentIdentity.key(w);
            if (k.contains(wk) || c.contains(core(w))) return w;
        }
        return null;
    }

    /** 닉네임을 막은 이유: code 는 API 오류 코드, status 는 HTTP 상태 */
    public record Rejection(int status, String code, String message) {
    }

    /**
     * 닉네임 문제 (없으면 null). existing 은 이미 있는 닉네임 원문 (유저 · 에이전트).
     * 메시지는 관리자에게 보여 줄 짧은 이유 — 비슷한 기존 이름 원문은 넣지 않는다 (다른 유저 닉네임 노출 방지).
     */
    public static Rejection rejection(String nickname, Collection<String> existing) {
        if (nickname == null || nickname.isBlank()) return new Rejection(400, "INVALID_NICKNAME", "닉네임이 비었습니다.");
        String nick = nickname.strip();
        if (!AgentIdentity.DISPLAYABLE.matcher(nick).matches())
            return new Rejection(400, "INVALID_NICKNAME", "닉네임은 게임에서 쓸 수 있는 글자 1~8자입니다.");
        if (bannedWord(nick) != null)
            return new Rejection(400, "BANNED_NICKNAME", "욕설 · 관리자 사칭 · 브랜드 · 유명인 이름은 쓸 수 없습니다.");
        String core = core(nick);
        if (core.isEmpty()) return new Rejection(400, "INVALID_NICKNAME", "숫자만으로 된 닉네임은 쓸 수 없습니다.");
        String key = AgentIdentity.key(nick);
        for (String other : existing) {
            if (other == null || other.isBlank()) continue;
            if (AgentIdentity.key(other).equals(key)) return new Rejection(409, "ALREADY_EXISTS", "이미 있는 닉네임과 같습니다.");
            String oc = core(other);
            if (oc.equals(core)) return new Rejection(409, "SIMILAR_NICKNAME", "이미 있는 닉네임과 숫자만 다릅니다.");
            if (core.length() >= 3 && oc.length() >= 3 && AgentNicknameModel.editDistance(oc, core) <= 1)
                return new Rejection(409, "SIMILAR_NICKNAME", "이미 있는 닉네임과 너무 비슷합니다.");
        }
        return null;
    }

    /** {@link #rejection} 의 메시지만 (없으면 null) */
    public static String problem(String nickname, Collection<String> existing) {
        Rejection r = rejection(nickname, existing);
        return r == null ? null : r.message();
    }

    /** 생성기가 만든 이름에 숫자 꼬리(바다11 · Moss42)가 붙었으면 true. 관리자가 직접 적은 이름은 막지 않는다 */
    public static boolean digitTail(String nickname) {
        return nickname != null && nickname.strip().matches(".*\\D[0-9０-９]+$");
    }

    /** 지금 쓰는 닉네임 원문 (유저 · 에이전트 카드) */
    public List<String> existing() {
        return db.sql("SELECT nickname FROM players WHERE nickname IS NOT NULL UNION SELECT nickname FROM agent_cards")
                .query(String.class).list();
    }

    /** 관리자 화면 후보: 검사를 통과하고 서로도 겹치지 않는 이름 count 개 (못 채우면 있는 만큼) */
    public List<String> candidates(int count, Random rng) {
        return candidates(count, rng, existing());
    }

    static List<String> candidates(int count, Random rng, Collection<String> existing) {
        int want = Math.max(1, Math.min(10, count));
        List<String> taken = new ArrayList<>(existing);
        Set<String> out = new LinkedHashSet<>();
        Set<String> seen = new HashSet<>();
        for (int attempt = 0; out.size() < want && attempt < want * 80; attempt++) {
            String name = draw(rng);
            if (name == null || !seen.add(name)) continue;
            if (problem(name, taken) == null) {
                out.add(name);
                taken.add(name);
            }
        }
        return List.copyOf(out);
    }
}
