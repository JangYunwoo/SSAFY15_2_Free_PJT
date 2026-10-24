package com.ssafy.seoulisland.npc;

import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * 주민 대사 금칙어 검사 (설계 7-2). 금칙어는 {@code npc/world.json} 의 두 등급:
 * <ul>
 *   <li><b>막음</b>(block: NPC · AI · 인공지능 · 서버 · 프롬프트 · 플레이어 · 유저 · 로그인 · 개발자 · 시스템 메시지): 대사에 나오면 안 된다.
 *       단, 상대가 이번에 같은 말을 했고 대사가 되묻는 꼴("에이아이? 그게 뭐야")이면 통과. LLM 대사에 걸리면 한 번 다시 묻고,
 *       또 걸리면 세계관 노트({@code kind: meta})로 대신한다 ({@link NpcChatService})</li>
 *   <li><b>기록만</b>(record: 게임 · 캐릭터 · 레벨 · 퀘스트 · 버그): "야구 게임" · "영화 캐릭터"처럼 섬 문화 안에서도 자연스러워서 막지 않고 로그로 모아 본다</li>
 * </ul>
 * 같은 규칙으로 노트 · 버튼 대사도 검사한다 ({@code NpcNotesTest}).
 */
final class NpcGuard {

    /** world.json 의 forbidden 칸: 묶음 이름 → 같은 뜻으로 보는 표기들 */
    record Forbidden(Map<String, List<String>> block, Map<String, List<String>> record) {
    }

    static final Forbidden FORBIDDEN = load();

    private static Forbidden load() {
        try (InputStream in = NpcGuard.class.getResourceAsStream("/npc/world.json")) {
            if (in == null) {
                throw new IllegalStateException("npc/world.json 이 없음");
            }
            Map<String, Object> world = JsonMapper.builder().build().readValue(in, new TypeReference<Map<String, Object>>() { });
            Map<?, ?> f = (Map<?, ?>) world.get("forbidden");
            return new Forbidden(groups(f.get("block")), groups(f.get("record")));
        } catch (IOException e) {
            throw new IllegalStateException("npc/world.json 을 읽지 못함", e);
        }
    }

    private static Map<String, List<String>> groups(Object raw) {
        Map<String, List<String>> out = new LinkedHashMap<>();
        ((Map<?, ?>) raw).forEach((k, v) -> {
            if (!String.valueOf(k).startsWith("_")) {
                out.put(String.valueOf(k), ((List<?>) v).stream().map(String::valueOf).toList());
            }
        });
        return out;
    }

    /** 표기 하나가 글에 있나. 영어 표기(AI · NPC)는 앞뒤가 영어 글자가 아닐 때만 ("MAIN" 의 AI 는 아님) */
    static boolean has(String text, String word) {
        if (text == null) {
            return false;
        }
        if (word.chars().allMatch(c -> c < 128)) {
            return Pattern.compile("(?<![A-Za-z])" + Pattern.quote(word) + "(?![A-Za-z])").matcher(text).find();
        }
        return text.contains(word);
    }

    static boolean hasAny(String text, List<String> words) {
        return words.stream().anyMatch(w -> has(text, w));
    }

    /** 자기가 AI · 프로그램이라고 인정하는 말 ("나는 프로그램이야"). "프로그램이야?" 처럼 되묻는 건 아님 */
    static final Pattern ADMIT = Pattern.compile("(AI|에이아이|인공지능|프로그램|챗봇|언어\\s?모델|로봇)(이야|야|예요|이에요|입니다|맞아|가 맞)(?![?？])");

    /** 막음 묶음 중 대사에 걸린 것 (상대가 그 말을 했고 되묻는 꼴이면 뺀다) + 인정하는 말("인정"). says: 상대가 이번에 한 말 */
    static List<String> blocked(String says, String speech) {
        List<String> out = new ArrayList<>();
        if (speech != null && ADMIT.matcher(speech).find()) {
            out.add("인정");
        }
        FORBIDDEN.block().forEach((group, words) -> {
            boolean echo = hasAny(says, words) && speech.contains("?");
            if (hasAny(speech, words) && !echo) {
                out.add(group);
            }
        });
        return out;
    }

    /** 기록만 묶음 중 대사에 나온 것 */
    static List<String> recorded(String speech) {
        List<String> out = new ArrayList<>();
        FORBIDDEN.record().forEach((group, words) -> {
            if (hasAny(speech, words)) {
                out.add(group);
            }
        });
        return out;
    }

    private NpcGuard() {
    }
}
