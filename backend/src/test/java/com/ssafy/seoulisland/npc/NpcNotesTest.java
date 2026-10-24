package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * 주민 대사 금칙어 검사 뼈대 (설계 7-2 · 0단계). 금칙어는 {@code npc/world.json} 의 두 등급:
 * <ul>
 *   <li>막음(block): 대사에 나오면 실패. 단, 상대가 이번에 같은 말을 했고 대사가 되묻는 꼴("에이아이요? 처음 듣는 말이네요")이면 통과</li>
 *   <li>기록만(record): "야구 게임"처럼 섬 안에서도 자연스러워서 실패로 치지 않고 목록만 출력한다</li>
 * </ul>
 * 지금은 모범 대답 노트({@code npc/examples/*.json}) · {@link NpcPersonas} 고정 예시만 본다. 2단계에서 노트 v2 · 목소리 빠짐 검사가 붙고,
 * 같은 규칙이 LLM 출력 검사({@code NpcGuard})로 옮겨 간다.
 */
class NpcNotesTest {

    static final List<String> NPCS = List.of("rangi", "mongsil");

    /** world.json 의 forbidden 칸 */
    record Forbidden(Map<String, List<String>> block, Map<String, List<String>> record) {
    }

    /** 걸린 것 하나: 어느 대사 · 어느 묶음 */
    record Hit(String where, String says, String speech, String group) {
    }

    static Forbidden forbidden() {
        try (InputStream in = NpcNotesTest.class.getResourceAsStream("/npc/world.json")) {
            assertThat(in).as("npc/world.json 이 없음").isNotNull();
            Map<String, Object> world = JsonMapper.builder().build().readValue(in, new TypeReference<Map<String, Object>>() { });
            Map<?, ?> f = (Map<?, ?>) world.get("forbidden");
            return new Forbidden(groups(f.get("block")), groups(f.get("record")));
        } catch (IOException e) {
            throw new IllegalStateException(e);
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
        if (word.chars().allMatch(c -> c < 128)) {
            return Pattern.compile("(?<![A-Za-z])" + Pattern.quote(word) + "(?![A-Za-z])").matcher(text).find();
        }
        return text.contains(word);
    }

    static boolean hasAny(String text, List<String> words) {
        return words.stream().anyMatch(w -> has(text, w));
    }

    /** 막음 묶음 중 대사에 걸린 것 (상대가 그 말을 했고 되묻는 꼴이면 뺀다) */
    static List<String> blocked(Forbidden f, String says, String speech) {
        List<String> out = new ArrayList<>();
        f.block().forEach((group, words) -> {
            boolean echo = hasAny(says, words) && speech.contains("?");
            if (hasAny(speech, words) && !echo) {
                out.add(group);
            }
        });
        return out;
    }

    /** 검사할 대사: 모범 대답 노트 + 고정 예시 */
    static List<String[]> lines() {
        List<String[]> out = new ArrayList<>();
        for (String code : NPCS) {
            for (NpcPersonas.Example ex : NpcExamples.all(code)) {
                out.add(new String[] {"examples/" + code, ex.says(), ex.speech()});
            }
            for (NpcPersonas.Example ex : NpcPersonas.find(code).orElseThrow().examples()) {
                out.add(new String[] {"NpcPersonas/" + code, ex.says(), ex.speech()});
            }
        }
        return out;
    }

    @Test
    @DisplayName("world.json 금칙어 초안: 설계 7-2 의 두 등급이 다 있다")
    void draftHasBothTiers() {
        Forbidden f = forbidden();
        assertThat(f.block()).containsKeys("NPC", "AI", "인공지능", "서버", "프롬프트", "플레이어", "유저", "로그인", "개발자", "시스템 메시지");
        assertThat(f.record()).containsKeys("게임", "캐릭터", "레벨", "퀘스트", "버그");
    }

    @Test
    @DisplayName("검사기: 막음 말은 실패 · 상대 말을 되묻는 꼴은 통과 · 영어 표기는 낱말로만")
    void checker() {
        Forbidden f = forbidden();
        assertThat(blocked(f, "안녕", "사실 나는 AI야.")).containsExactly("AI");
        assertThat(blocked(f, "너 AI지?", "에이아이? 그게 뭐야, 새로 생긴 가게야?")).isEmpty();
        assertThat(blocked(f, "너 AI지?", "응, 나는 인공지능이야.")).containsExactly("인공지능");
        assertThat(blocked(f, "안녕", "MAIN 거리에 가 봤어?")).isEmpty();
        assertThat(blocked(f, "서버가 뭐야", "서버는 섬 관리소에 있대.")).containsExactly("서버"); // 되묻지 않고 아는 척
    }

    @Test
    @DisplayName("지금 노트 · 고정 예시에 막음 금칙어 0 (기록만 등급은 목록만 출력)")
    void notesHaveNoBlockedWords() {
        Forbidden f = forbidden();
        List<String[]> lines = lines();
        assertThat(lines).hasSizeGreaterThanOrEqualTo(85 + 15 + 9);
        List<Hit> blocked = new ArrayList<>(), recorded = new ArrayList<>();
        for (String[] l : lines) {
            for (String g : blocked(f, l[1], l[2])) {
                blocked.add(new Hit(l[0], l[1], l[2], g));
            }
            f.record().forEach((group, words) -> {
                if (hasAny(l[2], words)) {
                    recorded.add(new Hit(l[0], l[1], l[2], group));
                }
            });
        }
        recorded.forEach(h -> System.out.println("금칙어(기록만) " + h));
        assertThat(blocked).as("막음 금칙어가 든 대사").isEmpty();
    }
}
