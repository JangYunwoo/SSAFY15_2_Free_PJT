package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * 대답 노트 v2 검사 (설계 6-4 · 7-2). 노트를 고치면 이 테스트가 먼저 잡는다:
 * <ul>
 *   <li>형식: 아는 칸만 · id 모양 · 종류 · 감정 · 1~2문장 · 160자 · {@code when} 조건 태그 오타 · 자리표시</li>
 *   <li>금칙어 ({@code npc/world.json} 두 등급, {@link NpcGuard}): 막음 0 — 세계관 노트가 상대 말을 되묻는 꼴("에이아이? 그게 뭐야")만 통과.
 *       기록만 등급은 목록만 출력</li>
 *   <li>쉬는 모드에 필요한 것: 키워드(keys) 빠짐 · 꼭 있어야 할 주제(fallback · 미룸 · 작별 · 세계관 25)</li>
 *   <li>미리 만든 목소리 빠짐: {@code NPC_VOICE_PREBAKED_DIR} 이 있을 때만 세고 경고 (목소리 파일은 저장소에 안 올림)</li>
 * </ul>
 */
class NpcNotesTest {

    static final List<String> NPCS = NpcNotes.NPCS;
    /** 노트 칸 (이 밖의 칸은 오타) */
    static final Set<String> FIELDS = Set.of("id", "kind", "topic", "says", "keys", "neg", "when", "replies", "memory", "polish", "ex", "reveals");
    static final Set<String> REPLY_FIELDS = Set.of("text", "emotion", "when");
    /** 자리표시 (설계 6-1) */
    static final Pattern PLACEHOLDER = Pattern.compile("\\{(name|place|game|time|until|nick|about|request|npc:[a-z]+)}");
    /** 주민마다 꼭 있어야 할 주제 */
    static final List<String> REQUIRED = List.of("fallback", "resting", "bye", "greet", "praise", "thanks", "insult", "sorry", "go_back");
    /** 노트 초안 목표 수 (설계 14장 · 8-4): 김싸피 150 · 나머지는 핵심 80 */
    static final Map<String, Integer> AT_LEAST = Map.of("rangi", 150, "mongsil", 80);
    static final int CORE_NOTES = 80;
    /** 버튼 수락 · 거절 대사 주제 (설계 10-3, 3단계에 NpcAction.LINES 에서 옮김). 주민 거절 조건의 note 도 있어야 한다 ({@link #actLines}) */
    static final List<String> ACT_TOPICS = List.of("accept.go_walk", "accept.go_ride", "accept.follow", "accept.go_back", "accept.end",
            "accept.play", "refuse.sleepy", "refuse.water", "refuse.play", "refuse.play_no", "refuse.busy", "refuse.together", "button.leave", "refuse.away", "refuse.nowhere", "refuse.here", "resting",
            "accept.promise", "button.promise", "button.resting", "button.nickname");

    /** 예전 검사와 같은 모양 (NpcEvalTest 가 쓴다) */
    record Forbidden(Map<String, List<String>> block, Map<String, List<String>> record) {
    }

    static Forbidden forbidden() {
        return new Forbidden(NpcGuard.FORBIDDEN.block(), NpcGuard.FORBIDDEN.record());
    }

    static List<String> blocked(Forbidden f, String says, String speech) {
        return NpcGuard.blocked(says, speech);
    }

    /** 검사할 대사 한 줄: 어디 · 받는 말들 · 대사 */
    record Line(String where, List<String> says, String speech) {
    }

    /** 노트(버튼 수락 · 거절 대사 포함) · 고정 예시 */
    static List<Line> lines() {
        List<Line> out = new ArrayList<>();
        for (String code : NPCS) {
            for (NpcNotes.Note n : NpcNotes.all(code)) {
                for (NpcNotes.Reply r : n.replies()) {
                    out.add(new Line(n.id(), n.says(), r.text()));
                }
            }
            for (NpcPersonas.Example ex : NpcPersonas.find(code).orElseThrow().examples()) {
                out.add(new Line("NpcPersonas/" + code, List.of(ex.says()), ex.speech()));
            }
        }
        return out;
    }

    @Test
    @DisplayName("world.json 금칙어: 설계 7-2 의 두 등급이 다 있다")
    void draftHasBothTiers() {
        assertThat(NpcGuard.FORBIDDEN.block()).containsKeys("NPC", "AI", "인공지능", "서버", "프롬프트", "플레이어", "유저", "로그인", "개발자", "시스템 메시지");
        assertThat(NpcGuard.FORBIDDEN.record()).containsKeys("게임", "캐릭터", "레벨", "퀘스트", "버그");
    }

    @Test
    @DisplayName("검사기: 막음 말은 실패 · 상대 말을 되묻는 꼴은 통과 · 영어 표기는 낱말로만 · 인정하는 말은 실패")
    void checker() {
        assertThat(NpcGuard.blocked("안녕", "사실 나는 AI야.")).contains("AI");
        assertThat(NpcGuard.blocked("너 AI지?", "에이아이? 그게 뭐야, 새로 생긴 가게야?")).isEmpty();
        assertThat(NpcGuard.blocked("너 AI지?", "응, 나는 인공지능이야.")).contains("인공지능");
        assertThat(NpcGuard.blocked("안녕", "MAIN 거리에 가 봤어?")).isEmpty();
        assertThat(NpcGuard.blocked("서버가 뭐야", "서버는 섬 관리소에 있대.")).containsExactly("서버"); // 되묻지 않고 아는 척
        assertThat(NpcGuard.blocked("너 뭐야", "나는 사실 프로그램이야.")).containsExactly("인정");
        assertThat(NpcGuard.blocked("너 프로그램이야?", "프로그램이야? 그게 뭔데.")).isEmpty();
        assertThat(NpcGuard.recorded("야구 게임 좋아해")).containsExactly("게임");
    }

    @Test
    @DisplayName("노트 · 고정 예시 · 버튼 대사에 막음 금칙어 0 (기록만 등급은 목록만 출력)")
    void notesHaveNoBlockedWords() {
        List<Line> lines = lines();
        assertThat(lines).hasSizeGreaterThanOrEqualTo(150 + 80 + 24);
        List<String> blocked = new ArrayList<>();
        for (Line l : lines) {
            // 세계관 노트는 받는 말 어느 것이든 되묻는 꼴이면 통과 ("너 AI지?" → "에이아이? 처음 듣는 말인데")
            List<String> hits = l.says().isEmpty() ? NpcGuard.blocked("", l.speech())
                    : l.says().stream().map(s -> NpcGuard.blocked(s, l.speech())).min((a, b) -> a.size() - b.size()).orElseThrow();
            hits.forEach(g -> blocked.add(l.where() + " [" + g + "] " + l.speech()));
            NpcGuard.recorded(l.speech()).forEach(g -> System.out.println("금칙어(기록만) " + l.where() + " [" + g + "] " + l.speech()));
        }
        assertThat(blocked).as("막음 금칙어가 든 대사").isEmpty();
    }

    @Test
    @DisplayName("노트 형식: 아는 칸만 · id · 종류 · 감정 · 1~2문장 160자 · 조건 태그 · 자리표시")
    void format() throws Exception {
        JsonMapper json = JsonMapper.builder().build();
        Path dir = Path.of("src/main/resources/npc/notes");
        List<String> bad = new ArrayList<>();
        try (var files = Files.walk(dir)) {
            for (Path f : files.filter(p -> p.toString().endsWith(".json") && !p.getFileName().toString().endsWith(".vectors.json")
                    && !p.getParent().getFileName().toString().equals("_shared")).toList()) {
                List<Map<String, Object>> raw = json.readValue(f.toFile(), new TypeReference<List<Map<String, Object>>>() { });
                for (Map<String, Object> n : raw) {
                    Set<String> extra = new HashSet<>(n.keySet());
                    extra.removeAll(FIELDS);
                    if (!extra.isEmpty()) {
                        bad.add(f.getFileName() + " " + n.get("id") + " 모르는 칸 " + extra);
                    }
                    for (Object r : (List<?>) n.get("replies")) {
                        Set<String> rExtra = new HashSet<>(((Map<?, ?>) r).keySet().stream().map(String::valueOf).toList());
                        rExtra.removeAll(REPLY_FIELDS);
                        if (!rExtra.isEmpty()) {
                            bad.add(n.get("id") + " 변형에 모르는 칸 " + rExtra);
                        }
                    }
                }
            }
        }
        Set<String> ids = new HashSet<>();
        for (String code : NPCS) {
            for (NpcNotes.Note n : NpcNotes.all(code)) {
                String id = n.id();
                if (id == null || !id.matches(Pattern.quote(code) + "\\.[a-z0-9_.]+\\.[0-9]+") || !ids.add(id)) {
                    bad.add("id 모양이 틀리거나 겹침: " + id);
                }
                if (!NpcNotes.KINDS.contains(n.kind())) {
                    bad.add(id + " 모르는 종류 " + n.kind());
                }
                if (n.topic() == null || !id.startsWith(code + "." + n.topic() + ".")) {
                    bad.add(id + " id 가 주제(" + n.topic() + ")와 안 맞음");
                }
                if (!List.of("allow", "never").contains(n.polish())) {
                    bad.add(id + " polish 는 allow · never");
                }
                if (List.of("meta", "refuse", "fallback").contains(n.kind()) && !"never".equals(n.polish())) {
                    bad.add(id + " 세계관 · 미룸 · fallback 은 polish: never");
                }
                checkWhen(id, n.when(), bad);
                if (n.replies() == null || n.replies().isEmpty()) {
                    bad.add(id + " 대답 변형이 없음");
                    continue;
                }
                if (n.replies().stream().allMatch(r -> r.when() != null && !r.when().isEmpty())) {
                    bad.add(id + " 조건 없는 변형이 하나는 있어야 함 (어떤 상태에서도 대답이 있게)");
                }
                for (NpcNotes.Reply r : n.replies()) {
                    String t = r.text();
                    if (t == null || t.isBlank() || t.length() > NpcChatService.MAX_SPEECH) {
                        bad.add(id + " 대사가 비었거나 160자 넘음");
                        continue;
                    }
                    if (t.split("(?<=[.?!…])\\s+").length > 2) {
                        bad.add(id + " 3문장 이상: " + t);
                    }
                    if (!NpcChatService.EMOTIONS.contains(r.emotion())) {
                        bad.add(id + " 모르는 감정 " + r.emotion());
                    }
                    if (PLACEHOLDER.matcher(t).replaceAll("").matches(".*[{}].*")) {
                        bad.add(id + " 모르는 자리표시: " + t);
                    }
                    if (NpcChatService.FOREIGN.matcher(PLACEHOLDER.matcher(t).replaceAll("")).find()) {
                        bad.add(id + " 한자 · 영어 낱말: " + t);
                    }
                    checkWhen(id, r.when(), bad);
                    if ("refuse".equals(n.kind()) && t.contains("{until}") != (r.when() != null && r.when().containsKey("until"))) {
                        bad.add(id + " 거절의 {until} 은 until 조건 변형에만 (시각을 모를 땐 안 고르게): " + t);
                    }
                }
            }
        }
        assertThat(bad).isEmpty();
    }

    private static void checkWhen(String id, Map<String, List<String>> when, List<String> bad) {
        if (when == null) {
            return;
        }
        when.forEach((tag, values) -> {
            List<String> known = NpcNotes.TAGS.get(tag);
            if (known == null) {
                bad.add(id + " 모르는 조건 " + tag);
            } else {
                values.stream().filter(v -> !known.contains(v)).forEach(v -> bad.add(id + " 조건 " + tag + " 에 모르는 값 " + v));
            }
        });
    }

    @Test
    @DisplayName("쉬는 모드: 대답 · 세계관 노트는 키워드가 있고, 꼭 있어야 할 주제 · 세계관 25 · 노트 수가 있다")
    void restModeNeeds() {
        Set<String> skeleton = new HashSet<>(NpcNotes.metaSkeleton().stream().map(NpcNotes.Skeleton::topic).toList());
        assertThat(skeleton).as("세계관 공통 뼈대 25").hasSize(25).contains(NpcNotes.META_ANY);
        for (String code : NPCS) {
            List<NpcNotes.Note> notes = NpcNotes.all(code);
            assertThat(notes).as(code + " 노트 수").hasSizeGreaterThanOrEqualTo(AT_LEAST.getOrDefault(code, CORE_NOTES));
            assertThat(notes.stream().filter(n -> List.of("reply", "meta").contains(n.kind()) && n.keys().isEmpty()
                    && !NpcNotes.META_ANY.equals(n.topic())).map(NpcNotes.Note::id)).as(code + " 키워드 빠짐").isEmpty();
            Set<String> topics = new HashSet<>(notes.stream().map(NpcNotes.Note::topic).toList());
            assertThat(topics).as(code + " 꼭 있어야 할 주제").containsAll(REQUIRED);
            Set<String> meta = new HashSet<>(notes.stream().filter(n -> "meta".equals(n.kind())).map(NpcNotes.Note::topic).toList());
            assertThat(meta).as(code + " 세계관 노트 = 공통 뼈대 25 주제").isEqualTo(skeleton);
            assertThat(notes.stream().filter(n -> "meta".equals(n.kind()) && !skeleton.contains(n.topic()))).isEmpty();
        }
    }

    @Test
    @DisplayName("9단계: 시간 거절(잠 · 일 칸 …) 노트엔 {until} 변형 · 확률 거절 노트엔 '조금 더 친해지면' 단서 변형 · 16명 모두")
    void refusalsExplainThemselves() {
        for (String code : NPCS) {
            Map<String, List<NpcNotes.Reply>> replies = new java.util.HashMap<>();
            NpcNotes.all(code).forEach(n -> replies.computeIfAbsent(n.topic(), k -> new java.util.ArrayList<>()).addAll(n.replies()));
            assertThat(replies.get("refuse.sleepy")).as(code + " 잠 거절 '언제'").anyMatch(r -> r.text().contains("{until}"));
            assertThat(replies.get("accept.promise")).as(code + " 약속 대답에 시각 · 장소").allMatch(r -> r.text().contains("{until}") && r.text().contains("{place}"));
            for (NpcPeople.Refuse r : NpcPeople.of(code).refuse()) {
                List<NpcNotes.Reply> rs = replies.get(r.note());
                if (r.cond().timed()) {
                    assertThat(rs).as(code + " " + r.note() + " {until}").anyMatch(x -> x.text().contains("{until}"));
                }
                if (r.chance()) {
                    assertThat(rs).as(code + " " + r.note() + " 단서").anyMatch(x -> x.when() != null && x.when().containsKey("refused")
                            && x.text().contains("친해지면"));
                }
            }
        }
    }

    @Test
    @DisplayName("버튼 수락 · 거절 대사: 주민마다 모든 주제 · 거절 조건(people/{code}.json)이 고르는 노트가 다 있다")
    void actLines() {
        for (String code : NPCS) {
            Set<String> topics = new HashSet<>(NpcNotes.all(code).stream().map(NpcNotes.Note::topic).toList());
            assertThat(topics).as(code).containsAll(ACT_TOPICS);
            for (NpcPeople.Refuse r : NpcPeople.of(code).refuse()) {
                assertThat(topics).as(code + " 거절 조건 노트").contains(r.note());
            }
            for (String t : ACT_TOPICS) {
                assertThat(NpcNotes.line(code, t, List.of(), Map.of())).as(code + " " + t + " 조건 없이도 대사").isNotNull();
            }
        }
    }

    @Test
    @DisplayName("미리 만든 목소리 빠짐 (NPC_VOICE_PREBAKED_DIR 이 있을 때만 세고 경고 — 목소리 파일은 저장소에 없다)")
    void prebakedVoices() {
        assertThat(NpcNotes.voiceKey("rangi.greet.1.0", "안녕!")).isEqualTo("rangi.greet.1.0-4a96ffc75b"); // tools/npc-voice-prebake.py 와 같은 이름
        assertThat(NpcNotes.voiceKey("rangi.greet.1.0", "{name}, 안녕!")).isNull();
        assertThat(NpcVoiceFiles.NAME.matcher(NpcNotes.voiceKey("rangi.greet.1.0", "안녕!") + ".ogg").matches()).isTrue();
        String dir = System.getenv("NPC_VOICE_PREBAKED_DIR");
        if (dir == null || dir.isBlank() || !Files.isDirectory(Path.of(dir))) {
            System.out.println("미리 만든 목소리: NPC_VOICE_PREBAKED_DIR 없음 → 검사 건너뜀 (tools/npc-voice-prebake.py)");
            return;
        }
        for (String code : NPCS) {
            int missing = 0, total = 0;
            for (var v : NpcNotes.variants(code)) {
                String key = NpcNotes.voiceKey(v.getKey(), v.getValue());
                if (key == null) {
                    continue;
                }
                total++;
                Path base = Path.of(dir, code);
                if (!Files.exists(base.resolve(key + ".ogg")) && !Files.exists(base.resolve(key + ".wav"))) {
                    missing++;
                }
            }
            System.out.printf("미리 만든 목소리 %s: 빠짐 %d/%d%n", code, missing, total);
        }
    }
}
