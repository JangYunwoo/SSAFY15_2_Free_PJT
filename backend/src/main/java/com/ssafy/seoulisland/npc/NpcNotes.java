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
 * {@code when} 조건(설계 4-4 태그: 시간 · 하는 일 · 기분 · 기운 · 친한 정도 · 기억)은 {@link NpcState} 태그와 맞춘다 (3단계): 노트 전체 조건이 안 맞으면
 * 그 노트는 안 고르고, 변형은 맞는 것 중 조건이 더 구체적인(조건 칸이 많은) 것을 먼저 고른다. 태그를 모르면(빈 태그) 조건 있는 노트 · 변형은 안 고른다.
 * 세계관 노트({@code kind: meta})는 모든 주민 공통 뼈대 {@code notes/_shared/meta.json} 의 주제 · 받는 말 · 키워드를 물려받고 대답만 주민 말투로 쓴다.
 */
final class NpcNotes {

    /** 노트 종류 (설계 6-1). example: LLM 예시로만 쓰고 쉬는 모드에선 안 고름 (버튼 누른 뒤 말 · 없는 곳 같은 대화 모드 장면) */
    static final List<String> KINDS = List.of("reply", "meta", "refuse", "accept", "button", "mutter", "passby", "fallback", "example");
    /** 조건 태그 (설계 4-4 + 시간표 칸). 노트 검사가 오타를 잡는다 */
    static final Map<String, List<String>> TAGS = Map.ofEntries(
            Map.entry("time", List.of("dawn", "morning", "noon", "afternoon", "evening", "night")),
            Map.entry("doing", List.of("patrol", "work", "rest", "walk", "sleep", "watch_lights", "talk")),
            // 시간표 칸 이름 (주민마다 다름, people/{code}.json 에서 모음)
            Map.entry("slot", NpcPeople.CODES.stream().flatMap(c -> NpcPeople.of(c).day().stream().map(NpcPeople.Slot::slot)).distinct().toList()),
            Map.entry("mood", List.of("down", "calm", "good", "great")),
            Map.entry("energy", List.of("tired", "ok", "lively")),
            Map.entry("bond", List.of("new", "known", "friend", "close")),
            // 기억 (설계 14-2 10단계): has_memory 아무 기억 · 사건 종류 = 아직 안 물어본 중요한 일 ({@link NpcIntent#LIFE_KINDS}, "시험은 어땠어?")
            Map.entry("memo", java.util.stream.Stream.concat(java.util.stream.Stream.of("has_memory"), NpcIntent.LIFE_KINDS.stream()).toList()),
            // 지금 듣는 중요한 일 (life_event 의도의 사건 종류) — life_event 노트 변형
            Map.entry("event", NpcIntent.LIFE_KINDS),
            // 오늘 같이 놀이를 했나 · 이번 판 결과 (설계 12장, 주민 쪽에서 본 결과: won 주민이 이김 · lost 짐)
            Map.entry("played", List.of("won", "lost")),
            // 이번 판 차이 (npc-play-friends 2): close 1초 안 · big 5초 넘게 · normal 그 사이 (화면이 보낸 시간 차)
            Map.entry("margin", List.of("close", "normal", "big")),
            // 배틀에서 누가 나를 쓰러뜨렸나 (npc-play-friends 3): npc 같이 한 주민
            Map.entry("ko", List.of("npc")),
            // 버튼 거절 (설계 14-2 9단계): until 풀리는 섬 시각을 알 때 ({until} 자리표시 변형) · refused 확률 거절일 때 ("조금 더 친해지면…" 단서 변형)
            Map.entry("until", List.of("set")),
            Map.entry("refused", List.of("chance")),
            // 이 사람에게 낸 오늘 부탁 (2단계 request_status 노트, "부탁" 이 든 말에만 붙인다): 서버 부탁 상태 그대로
            Map.entry("request", List.of("new", "open", "ready", "done", "gift")));
    /** 의도 → 대답 주제 (의도가 잡히면 그 주제 노트에서만 고른다) */
    static final Map<String, String> INTENT_TOPIC = Map.of(
            NpcIntent.BYE, "bye", NpcIntent.GO_BACK, "go_back", NpcIntent.PRAISE, "praise", NpcIntent.THANKS, "thanks",
            NpcIntent.INSULT, "insult", NpcIntent.SORRY, "sorry",
            NpcIntent.GO_WITH, "resting", NpcIntent.GO_WITH_UNKNOWN, "resting", NpcIntent.FOLLOW_ME, "resting", NpcIntent.PLAY, "resting");
    /** 중요한 일 → 대답 주제 (설계 14-2 10단계). 없는 종류는 {@code life_event} 노트 (변형 조건 {@code event}) */
    static final Map<String, String> EVENT_TOPIC = Map.of("birthday", "birthday_me", "good_news", "good_news");
    /** 쉬는 모드 대답으로 안 고르는 종류 (LLM 예시 · 혼잣말 · 버튼 대사는 따로 쓴다) */
    static final Set<String> NOT_IN_REST = Set.of("example", "mutter", "passby", "accept", "button");
    /** 세계관 말인데 주제 키워드에 안 걸리면 */
    static final String META_ANY = "meta.any";
    static final String FALLBACK = "fallback";
    /** 부정어: 이게 있으면 {@code neg: false} 노트는 안 고르고, 없으면 {@code neg: true} 노트는 안 고른다 ("고양이 좋아" ↔ "고양이 싫어") */
    static final Pattern NEGATION = Pattern.compile("싫|말자|않|별로|(?<![가-힣])(안|못)\\s|안(좋|먹|돼|되|해|했|가|갈|와|자|잤|봤)|못(하|해|했|가|자|잤|먹|봤)");
    /** 받는 말 · 키워드 비교 전에 뗄 것 (띄어쓰기 · 문장부호) */
    private static final Pattern NOT_WORD = Pattern.compile("[^가-힣ㄱ-ㅎㅏ-ㅣa-z0-9]");

    /** 대답 변형 하나. when: 이 변형만의 조건 (태그 → 맞는 값들) */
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
            Map<String, List<String>> when, List<Reply> replies, Boolean memory, String polish, Ex ex, List<String> reveals) {
        /** 이 노트 대답이 말하는 주민 사실 id ({@link NpcKnown}, 수첩 '알게 된 것'). 없으면 빈 목록 */
        public List<String> reveals() {
            return reveals == null ? List.of() : reveals;
        }

        public List<String> says() {
            return says == null ? List.of() : says;
        }

        public List<String> keys() {
            return keys == null ? List.of() : keys;
        }
    }

    /**
     * 공통 뼈대 (설계 8-4 첫 층, {@code notes/_shared/{meta,common,act}.json}): 모든 주민이 받는 주제의 종류 · 받는 말 · 키워드 · 부정어 짝 ·
     * 다듬기 · 대답 방향(about) · 결이 드러나는 축(axis, {@code _shared/axes.json}). 주민 노트에 이 칸들이 없으면 뼈대 것을 물려받는다 —
     * 주민 파일엔 id · 주제 · 대답만 쓰면 된다. {@code about_<code>} (다른 주민 이야기) 뼈대는 주민 데이터의 이름 · 부르는 말로 만든다
     */
    record Skeleton(String topic, String kind, List<String> says, List<String> keys, Boolean neg, String polish, String about, String axis) {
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

    /** 주민 code (people 폴더에서 찾은 생활 주민, {@link NpcPeople#CODES}) */
    static final List<String> NPCS = NpcPeople.CODES;
    private static final JsonMapper JSON = JsonMapper.builder().build();
    /** 공통 뼈대 파일 (세계관 · 대답 · 버튼) */
    static final List<String> SKELETON_FILES = List.of("meta", "common", "act");
    private static final List<Skeleton> SKELETON = skeletons();
    private static final Map<String, List<Note>> NOTES = new LinkedHashMap<>();

    static {
        for (String code : NpcPeople.PERSONA_CODES) {
            NOTES.put(code, List.copyOf(load(code)));
        }
    }

    private static List<Skeleton> skeletons() {
        List<Skeleton> out = new ArrayList<>();
        Set<String> topics = new java.util.HashSet<>();
        for (String f : SKELETON_FILES) {
            for (Skeleton s : readList("/npc/notes/_shared/" + f + ".json", new TypeReference<List<Skeleton>>() { })) {
                if (!topics.add(s.topic())) {
                    throw new IllegalStateException("공통 뼈대 주제가 겹침: " + s.topic());
                }
                out.add(f.equals("meta") && s.kind() == null ? new Skeleton(s.topic(), "meta", s.says(), s.keys(), s.neg(), "never", s.about(), s.axis()) : s);
            }
        }
        // 다른 주민 이야기 (설계 8-3): 그 주민의 이름 · 부르는 말이 받는 말 · 키워드
        for (String code : NpcPeople.CODES) {
            NpcPeople.Person p = NpcPeople.of(code);
            List<String> keys = new ArrayList<>(p.aliases());
            if (p.name() != null && !keys.contains(p.name())) {
                keys.addFirst(p.name());
            }
            out.add(new Skeleton("about_" + code, "reply", List.of(p.name() + " 알아?"), List.copyOf(keys), null, "allow",
                    p.name() + " 이야기 → 관계표(world.json relations)와 그 주민 성격대로. 표에 없는 사이면 '이름은 들어 봤어' 정도로만", null));
        }
        return List.copyOf(out);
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
                        out.add(s == null ? n : new Note(n.id(), n.kind() == null ? s.kind() : n.kind(), n.topic(),
                                n.says == null ? s.says() : n.says(), n.keys == null ? s.keys() : n.keys(), n.neg() == null ? s.neg() : n.neg(),
                                n.when(), n.replies(), n.memory(), n.polish() == null ? s.polish() : n.polish(), n.ex(), n.reveals));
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

    /** 공통 뼈대 전부 (세계관 · 대답 · 버튼 · 다른 주민 이야기) */
    static List<Skeleton> skeleton() {
        return SKELETON;
    }

    /** 세계관 공통 뼈대 (25 주제) */
    static List<Skeleton> metaSkeleton() {
        return SKELETON.stream().filter(s -> "meta".equals(s.kind())).toList();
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
        return pick(code, message, intent, recent, Map.of());
    }

    /** tags: 지금 주민 상태 태그 ({@link NpcState.Snapshot#tags}, 설계 4-4). 조건이 안 맞는 노트 · 변형은 안 고른다 */
    static Pick pick(String code, String message, NpcIntent.Result intent, List<String> recent, Map<String, String> tags) {
        List<Note> notes = all(code).stream().filter(n -> matches(n.when(), tags)).toList();
        String said = flat(message);
        boolean negated = NEGATION.matcher(NpcIntent.normalize(message == null ? "" : message)).find();
        String topic = intent == null ? null : NpcIntent.LIFE_EVENT.equals(intent.intent())
                ? EVENT_TOPIC.getOrDefault(intent.event(), NpcIntent.LIFE_EVENT) : INTENT_TOPIC.get(intent.intent());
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
        int bestScore = 0, bestLength = 0, bestSpecific = 0;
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
            int specific = specificity(n.when());
            // 점수가 같으면 조건이 더 구체적인 노트 → 맞은 글자가 긴 노트 (설계 6-3)
            if (score > bestScore || (score == bestScore && score > 0
                    && (specific > bestSpecific || (specific == bestSpecific && length > bestLength)))) {
                best = n;
                bestScore = score;
                bestLength = length;
                bestSpecific = specific;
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
            best = notes.stream().filter(n -> FALLBACK.equals(n.kind())).max(Comparator.comparingInt(n -> specificity(n.when()))).orElse(null);
            how = "fallback";
        }
        if (best == null) {
            return null;
        }
        int i = variant(best, recent, tags);
        return i < 0 ? null : new Pick(best, best.replies().get(i), best.id() + "." + i, how);
    }

    /** 조건이 다 맞나 (조건 없음 = 언제나). 태그 하나라도 모르거나 값이 다르면 안 맞음 */
    static boolean matches(Map<String, List<String>> when, Map<String, String> tags) {
        if (when == null || when.isEmpty()) {
            return true;
        }
        for (Map.Entry<String, List<String>> c : when.entrySet()) {
            String v = tags == null ? null : tags.get(c.getKey());
            if (v == null || !c.getValue().contains(v)) {
                return false;
            }
        }
        return true;
    }

    /**
     * 조건이 얼마나 구체적인가: 조건 칸 수. 기억 조건이 중요한 일(memo: exam …)이면 하나 더 친다 —
     * 친한 정도 · 시간 변형보다 "시험은 어땠어?" 가 먼저 나오게 (설계 14-2 10단계)
     */
    static int specificity(Map<String, List<String>> when) {
        if (when == null) {
            return 0;
        }
        List<String> memo = when.get("memo");
        return when.size() + (memo != null && memo.stream().anyMatch(NpcIntent.LIFE_KINDS::contains) ? 1 : 0);
    }

    /** 최근에 안 쓴 변형 중 하나 (조건 없이) */
    static int variant(Note note, List<String> recent) {
        return variant(note, recent, null);
    }

    /**
     * 변형 고르기: 조건이 맞는 변형을 조건이 구체적인 무리부터 본다. 그 무리에 최근에 안 쓴 변형이 있으면 그중 하나,
     * 다 썼으면 덜 구체적인 무리로 내려가고, 모두 다 썼으면 가장 구체적인 무리에서 가장 오래전에 쓴 것. 맞는 변형이 없으면 −1.
     * tags 가 null 이면 조건을 보지 않는다 (예전처럼)
     */
    static int variant(Note note, List<String> recent, Map<String, String> tags) {
        int n = note.replies().size();
        java.util.TreeMap<Integer, List<Integer>> groups = new java.util.TreeMap<>(Comparator.reverseOrder());
        for (int i = 0; i < n; i++) {
            Reply r = note.replies().get(i);
            if (tags == null || matches(r.when(), tags)) {
                groups.computeIfAbsent(tags == null ? 0 : specificity(r.when()), k -> new ArrayList<>()).add(i);
            }
        }
        if (groups.isEmpty()) {
            return -1;
        }
        for (List<Integer> group : groups.values()) {
            List<Integer> fresh = group.stream().filter(i -> recent == null || !recent.contains(note.id() + "." + i)).toList();
            if (!fresh.isEmpty()) {
                return fresh.get(ThreadLocalRandom.current().nextInt(fresh.size()));
            }
        }
        List<Integer> top = groups.firstEntry().getValue();
        return top.stream().min(Comparator.comparingInt(i -> recent.indexOf(note.id() + "." + i))).orElseThrow();
    }

    /** 세계관 말에 대신 할 대답 ({@link NpcGuard} 가 LLM 대사를 막았을 때) */
    static Pick meta(String code, String message, List<String> recent) {
        return meta(code, message, recent, Map.of());
    }

    static Pick meta(String code, String message, List<String> recent, Map<String, String> tags) {
        return pick(code, message, new NpcIntent.Result(NpcIntent.META, "", "", List.of()), recent, tags);
    }

    /**
     * 버튼 수락 · 거절 대사 (설계 10-3, {@code accept.*} · {@code refuse.*} 노트): 그 주제 노트 중 조건이 맞고 가장 구체적인 노트의 변형.
     * {@code refuse.resting} 은 쉬는 모드 미룸 노트({@code topic: resting})와 같은 것. 없으면 null
     */
    static Pick line(String code, String key, List<String> recent, Map<String, String> tags) {
        String topic = "refuse.resting".equals(key) ? "resting" : key;
        Note best = all(code).stream().filter(n -> topic.equals(n.topic()) && matches(n.when(), tags))
                .max(Comparator.comparingInt(n -> specificity(n.when()))).orElse(null);
        if (best == null) {
            return null;
        }
        int i = variant(best, recent, tags);
        return i < 0 ? null : new Pick(best, best.replies().get(i), best.id() + "." + i, "line");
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
