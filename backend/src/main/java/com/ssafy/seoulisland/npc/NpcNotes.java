package com.ssafy.seoulisland.npc;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ThreadLocalRandom;
import java.util.regex.Pattern;

import org.springframework.core.io.Resource;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * 대답 노트 v2 (설계 6-1 · 6-3, {@code resources/npc/notes/{code}/*.json} 주제별 파일).
 *
 * <p>노트 하나 = 받는 말(says) · 쉬는 모드 키워드(keys · neg) · 대답 변형 여러 개(replies). 쓰임은 둘:
 * <ul>
 *   <li><b>쉬는 모드</b> (GPU 꺼짐 · 줄): 노트를 그대로 내보낸다 ({@link #pick}). 벡터 없이 규칙만 쓴다 — 의도 규칙({@link NpcIntent}) → 받는 말 · 키워드 →
 *       못 찾으면 fallback 노트. 같은 사람에게 같은 변형을 되풀이하지 않게 최근 변형 id 를 받아 피한다</li>
 *   <li><b>대화 모드</b>: LLM 에게 보여 줄 예시 ({@link NpcExamples}, D4). 노트를 그대로 내보내지 않는다</li>
 * </ul>
 * {@code when} 조건(기분 · 하는 일 · 시간 · 친한 정도)은 읽어 두기만 하고 3단계에서 켠다.
 * 세계관 노트({@code kind: meta})는 모든 주민 공통 뼈대 {@code notes/_shared/meta.json} 의 주제 · 받는 말 · 키워드를 물려받고 대답만 주민 말투로 쓴다.
 */
final class NpcNotes {

    /** 노트 종류 (설계 6-1). example: LLM 예시로만 쓰고 쉬는 모드에선 안 고름 (버튼 누른 뒤 말 · 없는 곳 같은 대화 모드 장면) */
    static final List<String> KINDS = List.of("reply", "meta", "refuse", "accept", "button", "mutter", "passby", "fallback", "example");
    /** 조건 태그 (설계 4-4). 노트 검사가 오타를 잡는다 */
    static final Map<String, List<String>> TAGS = Map.of(
            "time", List.of("dawn", "morning", "noon", "afternoon", "evening", "night"),
            "doing", List.of("patrol", "work", "rest", "walk", "sleep", "watch_lights", "talk"),
            "mood", List.of("down", "calm", "good", "great"),
            "energy", List.of("tired", "ok", "lively"),
            "bond", List.of("new", "known", "friend", "close"),
            "memo", List.of("has_memory"));
    /** 의도 → 대답 주제 (의도가 잡히면 그 주제 노트에서만 고른다) */
    static final Map<String, String> INTENT_TOPIC = Map.of(
            NpcIntent.BYE, "bye", NpcIntent.GO_BACK, "go_back", NpcIntent.PRAISE, "praise", NpcIntent.THANKS, "thanks",
            NpcIntent.INSULT, "insult", NpcIntent.SORRY, "sorry",
            NpcIntent.GO_WITH, "resting", NpcIntent.GO_WITH_UNKNOWN, "resting", NpcIntent.FOLLOW_ME, "resting", NpcIntent.PLAY, "resting");
    /** 쉬는 모드 대답으로 안 고르는 종류 (LLM 예시 · 혼잣말 · 버튼 대사는 따로 쓴다) */
    static final Set<String> NOT_IN_REST = Set.of("example", "mutter", "passby", "accept", "button");
    /** 세계관 말인데 주제 키워드에 안 걸리면 */
    static final String META_ANY = "meta.any";
    static final String FALLBACK = "fallback";
    /** 부정어: 이게 있으면 {@code neg: false} 노트는 안 고르고, 없으면 {@code neg: true} 노트는 안 고른다 ("고양이 좋아" ↔ "고양이 싫어") */
    static final Pattern NEGATION = Pattern.compile("싫|말자|않|별로|(?<![가-힣])(안|못)\\s|안(좋|먹|돼|되|해|했|가|갈|와|자|잤|봤)|못(하|해|했|가|자|잤|먹|봤)");
    /** 받는 말 · 키워드 비교 전에 뗄 것 (띄어쓰기 · 문장부호) */
    private static final Pattern NOT_WORD = Pattern.compile("[^가-힣ㄱ-ㅎㅏ-ㅣa-z0-9]");

    /** 대답 변형 하나. when 은 3단계 */
    record Reply(String text, String emotion, Map<String, List<String>> when) {
    }

    /** LLM 예시로 쓸 때의 상황 (모범 대답 노트에서 옮긴 것) */
    record Ex(String player, String context, String memory) {
    }

    /**
     * 노트 하나.
     *
     * @param neg null = 부정어와 상관없음 · true = 부정어가 있을 때만 · false = 부정어가 없을 때만
     */
    record Note(String id, String kind, String topic, List<String> says, List<String> keys, Boolean neg,
            Map<String, List<String>> when, List<Reply> replies, Boolean memory, String polish, Ex ex) {
        public List<String> says() {
            return says == null ? List.of() : says;
        }

        public List<String> keys() {
            return keys == null ? List.of() : keys;
        }
    }

    /** 공통 뼈대 (세계관 주제): 주제 · 받는 말 · 키워드 · 대답 방향 */
    record Skeleton(String topic, List<String> says, List<String> keys, String about) {
    }

    /**
     * 고른 대답.
     *
     * @param variant 변형 id ({노트 id}.{몇 번째}) — 되풀이 막기 · 목소리 파일 이름에 쓴다
     * @param how     어떻게 골랐나: intent(의도 주제) · says(받는 말과 같음) · keys(키워드) · fallback
     */
    record Pick(Note note, Reply reply, String variant, String how) {
        boolean fallback() {
            return "fallback".equals(how);
        }
    }

    static final List<String> NPCS = List.of("rangi", "mongsil");
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final List<Skeleton> SKELETON = readList("/npc/notes/_shared/meta.json", new TypeReference<List<Skeleton>>() { });
    private static final Map<String, List<Note>> NOTES = new LinkedHashMap<>();

    static {
        for (String code : NPCS) {
            NOTES.put(code, List.copyOf(load(code)));
        }
    }

    private static List<Note> load(String code) {
        Map<String, Skeleton> skeleton = new LinkedHashMap<>();
        SKELETON.forEach(s -> skeleton.put(s.topic(), s));
        List<Note> out = new ArrayList<>();
        try {
            Resource[] files = new PathMatchingResourcePatternResolver().getResources("classpath*:npc/notes/" + code + "/*.json");
            Arrays.sort(files, Comparator.comparing(r -> String.valueOf(r.getFilename())));
            for (Resource file : files) {
                try (InputStream in = file.getInputStream()) {
                    for (Note n : JSON.readValue(in, new TypeReference<List<Note>>() { })) {
                        Skeleton s = skeleton.get(n.topic());
                        out.add(s == null ? n : new Note(n.id(), n.kind(), n.topic(), n.says == null ? s.says() : n.says(),
                                n.keys == null ? s.keys() : n.keys(), n.neg(), n.when(), n.replies(), n.memory(), n.polish(), n.ex()));
                    }
                }
            }
        } catch (IOException e) {
            throw new IllegalStateException("NPC 대답 노트를 읽지 못함: " + code, e);
        }
        return out;
    }

    private static <T> T readList(String path, TypeReference<T> type) {
        try (InputStream in = NpcNotes.class.getResourceAsStream(path)) {
            if (in == null) {
                throw new IllegalStateException("없음: " + path);
            }
            return JSON.readValue(in, type);
        } catch (IOException e) {
            throw new IllegalStateException("NPC 노트 뼈대를 읽지 못함: " + path, e);
        }
    }

    /** 이 주민 노트 전체 */
    static List<Note> all(String code) {
        return NOTES.getOrDefault(code, List.of());
    }

    /** 세계관 공통 뼈대 */
    static List<Skeleton> skeleton() {
        return SKELETON;
    }

    /** 비교용으로 다듬은 말: 줄임말 사전 → 소문자 → 띄어쓰기 · 문장부호 뗌 */
    static String flat(String message) {
        return NOT_WORD.matcher(NpcIntent.normalize(message == null ? "" : message).toLowerCase(Locale.ROOT)).replaceAll("");
    }

    /**
     * 쉬는 모드 대답 고르기 (설계 6-3). 순서:
     * <ol>
     *   <li>의도가 잡혔으면 ({@link #INTENT_TOPIC} · meta) 그 주제 노트 안에서만</li>
     *   <li>받는 말(says)과 말이 같으면 그 노트 (가장 확실)</li>
     *   <li>키워드: 말에 든 keys 수가 많은 노트 → 같으면 맞은 글자가 긴 노트. 부정어가 있으면 {@code neg:false} 노트는 빼고, 없으면 {@code neg:true} 노트는 뺀다</li>
     *   <li>못 찾으면 fallback 노트 (주민 말투로 "잘 못 들었어")</li>
     * </ol>
     * 고른 노트의 변형 중 최근에 쓰지 않은 것을 고른다 (recent: 이 사람에게 최근 쓴 변형 id, 오래된 것부터).
     */
    static Pick pick(String code, String message, NpcIntent.Result intent, List<String> recent) {
        List<Note> notes = all(code);
        String said = flat(message);
        boolean negated = NEGATION.matcher(NpcIntent.normalize(message == null ? "" : message)).find();
        String topic = intent == null ? null : INTENT_TOPIC.get(intent.intent());
        boolean meta = intent != null && NpcIntent.META.equals(intent.intent());
        List<Note> pool;
        String how = "keys";
        if (topic != null || meta) {
            pool = notes.stream().filter(n -> meta ? "meta".equals(n.kind()) : topic.equals(n.topic())).toList();
            how = "intent";
        } else {
            pool = notes.stream().filter(n -> !NOT_IN_REST.contains(n.kind()) && !FALLBACK.equals(n.kind())).toList();
        }
        Note best = null;
        int bestScore = 0, bestLength = 0;
        for (Note n : pool) {
            if (n.neg() != null && n.neg() != negated) {
                continue;
            }
            int score = 0, length = 0;
            for (String s : n.says()) {
                String f = flat(s);
                if (!f.isEmpty() && f.equals(said)) {
                    score += 100;
                    length += f.length();
                } else if (f.length() >= 5 && said.contains(f)) { // 짧은 받는 말("좋아해")은 다른 말 속에도 흔해서("냥이 좋아해?") 통째로 같을 때만
                    score += 2;
                    length += f.length();
                }
            }
            for (String k : n.keys()) {
                String f = flat(k);
                if (!f.isEmpty() && said.contains(f)) {
                    score++;
                    length += f.length();
                }
            }
            if (score > bestScore || (score == bestScore && score > 0 && length > bestLength)) {
                best = n;
                bestScore = score;
                bestLength = length;
            }
        }
        if (bestScore >= 100 && !"intent".equals(how)) {
            how = "says";
        }
        if (best == null && (topic != null || meta)) {
            // 의도 주제는 맞췄는데 키워드가 안 걸림 → 그 주제 아무 노트 (세계관이면 meta.any)
            List<Note> any = pool.stream().filter(n -> meta ? META_ANY.equals(n.topic()) : true)
                    .filter(n -> n.neg() == null || n.neg() == negated).toList();
            if (!any.isEmpty()) {
                best = any.get(ThreadLocalRandom.current().nextInt(any.size()));
            }
        }
        if (best == null) {
            best = notes.stream().filter(n -> FALLBACK.equals(n.kind())).findFirst().orElse(null);
            how = "fallback";
        }
        if (best == null) {
            return null;
        }
        int i = variant(best, recent);
        return new Pick(best, best.replies().get(i), best.id() + "." + i, how);
    }

    /** 최근에 안 쓴 변형 중 하나 (다 썼으면 가장 오래전에 쓴 것) */
    static int variant(Note note, List<String> recent) {
        int n = note.replies().size();
        List<Integer> fresh = new ArrayList<>();
        int oldest = 0, oldestAt = Integer.MAX_VALUE;
        for (int i = 0; i < n; i++) {
            int at = recent == null ? -1 : recent.indexOf(note.id() + "." + i);
            if (at < 0) {
                fresh.add(i);
            } else if (at < oldestAt) {
                oldest = i;
                oldestAt = at;
            }
        }
        return fresh.isEmpty() ? oldest : fresh.get(ThreadLocalRandom.current().nextInt(fresh.size()));
    }

    /** 세계관 말에 대신 할 대답 ({@link NpcGuard} 가 LLM 대사를 막았을 때) */
    static Pick meta(String code, String message, List<String> recent) {
        return pick(code, message, new NpcIntent.Result(NpcIntent.META, "", "", List.of()), recent);
    }

    /**
     * 미리 만든 목소리 파일 이름 (설계 6-5): {변형 id}-{문장 해시 10자}. 문장을 고치면 이름이 바뀌어 옛 파일을 쓰지 않는다.
     * 자리표시({name} 등)가 든 문장은 미리 못 만들어서 null. {@code tools/npc-voice-prebake.py} 와 같은 규칙
     */
    static String voiceKey(String variant, String text) {
        if (text == null || text.contains("{")) {
            return null;
        }
        try {
            byte[] h = MessageDigest.getInstance("SHA-1").digest(text.getBytes(StandardCharsets.UTF_8));
            return variant + "-" + HexFormat.of().formatHex(h).substring(0, 10);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    /** 노트에 있는 모든 변형: (변형 id, 문장) — 목소리 검사용 */
    static List<Map.Entry<String, String>> variants(String code) {
        List<Map.Entry<String, String>> out = new ArrayList<>();
        for (Note n : all(code)) {
            for (int i = 0; i < n.replies().size(); i++) {
                out.add(Map.entry(n.id() + "." + i, n.replies().get(i).text()));
            }
        }
        return out;
    }

    private NpcNotes() {
    }
}
