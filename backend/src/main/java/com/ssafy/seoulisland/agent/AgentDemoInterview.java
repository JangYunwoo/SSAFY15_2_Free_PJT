package com.ssafy.seoulisland.agent;

import java.util.*;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import com.ssafy.seoulisland.island.Island;

/**
 * 발표 시연 "나현 인터뷰" (docs/agents/nahyun-demo-interview.md).
 *
 * <p>설정으로 정한 오퍼레이터 한 명이 설정으로 정한 AI 주민(나현) 한 명에게 묻는 정해진 질문에만, LLM 없이 확정 대사로 답한다.
 * 스위치({@code AGENT_DEMO_INTERVIEW_ENABLED})가 꺼져 있거나 오퍼레이터 · 나현을 찾지 못하면 아무에게도 적용하지 않는다
 * (기존 대화 흐름 그대로). 표시 이름만 같은 다른 사람에게는 적용하지 않는다: 오퍼레이터는 플레이어 ID, 나현은 에이전트 로그인 ID로 찾는다.
 *
 * <p>질문 분류는 데이터(정규식 표)와 고정된 순서로 한다: 부정 · 사용법 질문 제외 → 구체 의도(어제 음식 → 어제 한 일) →
 * 이름 · 감정표현 · 하고 싶은 활동 → 출발 요청. 한 메시지에 여러 질문이 "~하고 / ~셨고 / 그리고 / 쉼표" 로 분명히 나뉘면
 * 나온 순서대로 답을 붙인다. 한 조각이라도 알 수 없으면 전체를 기존 대화로 넘긴다.
 */
@Service
public class AgentDemoInterview {
    public enum Intent { NAME, FOOD, YESTERDAY, EMOTE, ACTIVITY, PROCEED, DEPART }

    /** 확정 대사 (띄어쓰기 · 느낌표 그대로). 감정표현 · 출발은 대사가 아니라 행동이다. */
    static final Map<Intent,String> LINES = Map.of(
            Intent.NAME, "나현입니다!",
            Intent.FOOD, "마라탕 먹었어요!",
            Intent.YESTERDAY, "어제는 대출받아서 집샀어요!",
            Intent.ACTIVITY, "전 낚시할래요!");
    /**
     * 2026-11-20 시연: 따라오는 세 사람의 확정 대사 (표시 이름 → 의도 → 대사). 감정표현 · "마음껏 진행해주세요"(PROCEED)는 대사 없이 행동만.
     * 전체에게 물으면 이 순서(나현 → 현민 → 종빈)로 답한다.
     */
    public static final Map<String,Map<Intent,String>> LINES_BY_NAME = linesByName();
    /** 2026-11-20 3차: 기분 · 감정표현은 사람마다 다른 감정표현 (나현 😎 sobad · 현민 💃 dance · 종빈 🎉 hooray) */
    public static final Map<String,String> EMOTE_BY_NAME = Map.of("나현", "sobad", "현민", "dance", "다영", "hooray");
    private static Map<String,Map<Intent,String>> linesByName() {
        Map<String,Map<Intent,String>> out = new LinkedHashMap<>();
        out.put("나현", LINES);
        // 2026-11-20 3차: 사람마다 말투가 다르게 (현민: 밝은 해요체 · 종빈: 차분한 합니다체). 사용자가 대사를 정해 주면 바꾼다.
        out.put("현민", Map.of(Intent.NAME, "안녕하세요~ 저는 현민이에요!", Intent.FOOD, "어제는 피자 시켜 먹었어요~", Intent.YESTERDAY, "어제는 레이싱 하면서 놀았어요!", Intent.ACTIVITY, "저는 농사 지으러 갈래요~"));
        out.put("다영", Map.of(Intent.NAME, "반갑습니다. 다영이라고 합니다.", Intent.FOOD, "어제는 족발을 먹었습니다.", Intent.YESTERDAY, "어제는 한강에서 오리배를 탔습니다.", Intent.ACTIVITY, "저는 좀 쉬고 싶습니다."));
        return Collections.unmodifiableMap(out);
    }
    /** 일반적인 감정표현 요청의 기본값: 채팅 옆 기본 버튼 "😆 웃음" (기쁨 계열). */
    /** 2026-11-20 시연: 감정표현은 감정 종류와 상관없이 😎 she's so bad (감정표현 버튼 sobad) 로 통일 */
    static final String DEFAULT_EMOTE = "sobad";

    /** 분류 결과. intents 가 비어 있으면 시연 질문이 아니다(기존 대화로). emote 는 EMOTE 가 있을 때만. */
    public record Parsed(List<Intent> intents, String emote) {
        static final Parsed NONE = new Parsed(List.of(), null);
        public boolean recognized() { return !intents.isEmpty(); }
        public boolean has(Intent intent) { return intents.contains(intent); }
        /** 대사가 있는 의도들의 확정 대사를 질문에 나온 순서대로 한 줄로. 없으면 "". */
        public String reply() { return reply(LINES); }
        /** 그 사람의 대사표로 (LINES_BY_NAME) */
        public String reply(Map<Intent,String> lines) {
            StringJoiner out = new StringJoiner(" ");
            for (Intent i : intents) if (lines.containsKey(i)) out.add(lines.get(i));
            return out.toString();
        }
    }

    // ── 정규화 ─────────────────────────────────────────────
    private static final Pattern PUNCT = Pattern.compile("[\\s.,，!?？~^…·'\"“”‘’ㅋㅎㅠㅜ]+");
    /** 질문 앞의 호칭 · 대상 표현 (뜻은 같고 대상만 "모두"/"나현"인 말). 시간 · 부정어는 지우지 않는다. */
    private static final String ADDRESS = "(?:그럼|혹시|우선|먼저|여러분들?|여기계신분들|여기계신분|다들|모두들?|다같이|각자|한분씩|한분한분|한명씩|한사람씩|한번씩|돌아가면서|%s(?:아|야)|%s(?:님|씨)?(?:은|는|도|이)?)";

    static String compact(String raw) {
        String t = raw == null ? "" : raw.toLowerCase(Locale.ROOT);
        t = PUNCT.matcher(t).replaceAll("");
        return t.replace("뭐에요", "뭐예요").replace("뭐에여", "뭐예요").replace("머예요", "뭐예요").replace("머에요", "뭐예요");
    }
    static String stripAddress(String compact, String name) {
        String n = name == null || name.isBlank() ? "나현" : Pattern.quote(compact(name));
        Pattern lead = Pattern.compile("^" + ADDRESS.formatted(n, n));
        String t = compact, before;
        do { before = t; t = lead.matcher(t).replaceFirst(""); } while (!t.equals(before) && !t.isEmpty());
        return t;
    }

    // ── 나누기 · 제외 ─────────────────────────────────────
    /** 분명한 이음: 쉼표 · 그리고 · "드셨고 / 했고 / 소개하고 / 말고". "뭐 하고 싶어" · "하고 지냈어" 는 나누지 않는다. */
    private static final Pattern SPLIT = Pattern.compile("\\s*(?:[,，/]|그리고)\\s*|(?<=(?:셨|었|했|았|먹|소개하|소개해주|말))고\\s+(?!싶|있|계|지내|다니)|(?<=[?？!.])\\s+");
    /** 부정 · 그만두라는 말 (그 조각만 빠진다). */
    private static final Pattern NEGATED = Pattern.compile("(?:하지마|하지말|지마(?:세요|요|라|$)|지말(?:고|아|$)|지않|말아주|안할|안해|그만)");
    /** 기능 · 사용법 질문, 지난 말 확인, 다른 주제 (전체를 기존 대화로). */
    private static final Pattern EXCLUDED = Pattern.compile("(?:어떻게(?:해|하는|하면|써|쓰|눌|누르)|어디(?:에)?있|어딨|기능|사용법|쓰는법|하는법|방법|싶든|싶던|라며|다며|다고했|라고했|했죠|했지|했잖|금리|대출받)");
    private static final Pattern OTHER_TIME = Pattern.compile("(?:오늘|내일|모레|지금|이따|나중)");
    private static final Pattern YESTERDAY_WORD = Pattern.compile("(?:어제|어젯밤|어저께)");

    /** 맨 앞에서 나현이 아닌 사람을 부르거나 지목함: "주현아 …", "주현님은 …", "선생님 …" (뒤에 할 말이 이어질 때만). */
    private static final Pattern LEADING_CALL = Pattern.compile("^\\s*@?([가-힣]{2,5})(?:아|야|님|씨)(?:은|는|도|이|께서는|께서)?[\\s,，!?？~.:]+\\S");
    static boolean addressesSomeoneElse(String text, String name) {
        var m = LEADING_CALL.matcher(text == null ? "" : text);
        if (!m.find()) return false;
        return name == null || !AgentNames.aliases(name).contains(m.group(1));
    }

    // ── 의도 표 (위에서부터 먼저 맞는 것 하나) ──────────────────
    private static final Pattern FOOD_WORD = Pattern.compile("(?:먹|드셨|드신|드시|음식|메뉴|식사)");
    private static final Pattern DID_WORD = Pattern.compile("(?:했|하셨|하신|보냈|보내셨|지냈|지내셨|일|하루|근황|활동|있었|어땠|하고있었)");
    private static final List<Pattern> NAME = List.of(
            Pattern.compile("^(?:네|너|니|너의|당신|본인|님)?(?:이름|성함)(?:이|은|을|는)?(?:좀)?(?:(?:뭐|뭔|무엇)(?:야|예요|니|냐|임|이야|이에요|인가요|입니까|에요)?|뭔가요|뭐였죠|어떻게(?:돼|되|됩니까)(?:요|세요|시나요|나요)?|어떻게되세요|(?:알려|말해)(?:줘|주세요|주실래요|줄래|주시겠어요|줄래요)|요)?$"),
            Pattern.compile("^(?:뭐라고|어떻게)(?:부르면|불러드리면|불러야|부를까|불러드릴까)(?:돼|될까|되나요|될까요|돼요|되|해|할까요)?(?:요)?$"),
            Pattern.compile("^(?:간단히|간단하게|짧게)?(?:자기|본인)?소개(?:좀)?(?:하|해|해줘|해주세요|해주실래요|해주시겠어요|해볼까요|하세요|해보세요|부탁|부탁해|부탁해요|부탁드려요|부탁드립니다|부탁합니다)?$"),
            Pattern.compile("^누구(?:세요|야|니|신가요|십니까|신지소개(?:해주시겠어요|해주세요|해줘|해주실래요))$"));
    private static final Pattern EMOTE = Pattern.compile(
            "(?:감정(?:을)?(?:몸으로|동작으로)?(?:표현|보여)|기분을?(?:몸으로|동작으로)?(?:표현|보여)|리액션|이모트|기쁜표정(?:을)?보여|기뻐하는모습(?:을)?보여|기쁨을?표현|반가운마음을?(?:몸으로|동작으로)?표현|(?:하트|박수|만세|춤|손인사)(?:를|을)?(?:보여|해|쳐|춰|날려))"
            + "(?:을|를|좀|한번만?|한번씩|도)*(?:해|하|버튼|보여|눌러|부탁)?(?:을|를)?(?:눌러)?(?:줘|주세요|주실래요|줄래요|줄래|봐|봐요|볼까요|볼래요|드려요|드립니다|합니다|해요|요|자|달라|달라고요|주라)?$");
    private static final Pattern ACTIVITY = Pattern.compile("(?:(?:뭐|뭘|무엇을?|(?:무슨|어떤)(?:활동|컨텐츠|콘텐츠|놀이|게임|거|걸)(?:을|를)?)(?:하고싶|하시고싶|해보고싶|해보시고싶|할래|하실래|하실건|하실거|할거예요|할건가|할거야)|하고싶은(?:거|게|것|활동|일|컨텐츠|콘텐츠))");
    private static final Pattern ACK = Pattern.compile("^(?:네|넵|예|좋아요|좋습니다|그럼)$");
    /** "네 이제 마음껏 진행해주세요!" — 시연 진행자가 자유 활동을 시작하라고 할 때. 대답만 하고 행동은 바뀌지 않는다 (계속 따라다님). */
    private static final Pattern PROCEED = Pattern.compile("^(?:네|넵|예|좋아요|좋습니다|그럼|자|이제)*(?:마음껏|맘껏|자유롭게|편하게|편히)?(?:진행|시작)(?:해|하)(?:주세요|줘|주시죠|주시면돼요|세요|요|보세요|봐요|셔도돼요|셔도됩니다|시면돼요|시면됩니다)?$|^(?:네|넵|예|좋아요|그럼|자|이제)*(?:마음껏|맘껏|자유롭게|편하게)(?:즐겨|놀아|해)(?:주세요|줘|요|보세요|봐요)?$");
    private static final List<Pattern> DEPART = List.of(
            Pattern.compile("^(?:그럼|자|이제|우리|저희)*(?:같이|함께)(?:가자|가요|가볼까요|가볼까|갈까요|가실래요|가시죠|가봐요|가봅시다)$"),
            Pattern.compile("^(?:저|나|날|저를|나를)?따라(?:와|와요|오세요|와주세요|오실래요|와봐|와라)$"),
            Pattern.compile("^(?:그럼|자|이제|우리)*(?:같이|함께)?낚시하러(?:가자|가요|가볼까요|갈까요|가실래요|가시죠)$"),
            Pattern.compile("^(?:그럼|자|이제|우리)*출발(?:하자|할까요|할까|해요|합시다|하죠|해볼까요)$"));
    /** 특정 감정이 적힌 요청 → 그 버튼 (Island.EMOTES 와 같은 id). 위에서부터 먼저 맞는 것. */
    private static final List<Map.Entry<Pattern,String>> EMOTE_KIND = List.of(
            Map.entry(Pattern.compile("(?:하트|사랑)"), "heart"),
            Map.entry(Pattern.compile("박수"), "clap"),
            Map.entry(Pattern.compile("만세"), "hooray"),
            Map.entry(Pattern.compile("춤"), "dance"),
            Map.entry(Pattern.compile("(?:손인사|반가운|반가워)"), "wave"),
            Map.entry(Pattern.compile("(?:놀란|놀라|놀람)"), "wow"),
            Map.entry(Pattern.compile("(?:슬픈|슬픔|시무룩)"), "sad"),
            Map.entry(Pattern.compile("(?:기쁜|기뻐|기쁨|웃)"), "laugh"));

    /** 한 조각의 의도 (null = 모름). DEPART 는 앞의 것이 하나도 아닐 때만. */
    static Intent intentOf(String c) {
        boolean yesterday = YESTERDAY_WORD.matcher(c).find() && !OTHER_TIME.matcher(c).find();
        if (yesterday && FOOD_WORD.matcher(c).find()) return Intent.FOOD;
        if (yesterday && DID_WORD.matcher(c).find() && !c.contains("싶")) return Intent.YESTERDAY;
        if (NAME.stream().anyMatch(p -> p.matcher(c).matches())) return Intent.NAME;
        if (EMOTE.matcher(c).find() || MOOD.matcher(c).find()) return Intent.EMOTE;
        if (!YESTERDAY_WORD.matcher(c).find() && !c.contains("싶었") && !c.contains("하고있") && ACTIVITY.matcher(c).find()) return Intent.ACTIVITY;
        if (PROCEED.matcher(c).matches()) return Intent.PROCEED;
        if (DEPART.stream().anyMatch(p -> p.matcher(c).matches())) return Intent.DEPART;
        return null;
    }
    static String emoteOf(String c) { return DEFAULT_EMOTE; } // 시연: 하트 · 박수 등을 말해도 sobad 로 통일 (EMOTE_KIND 는 예전 매핑 기록)
    /** "지금 기분이 어때요?" — 기분을 물으면 감정표현으로 답한다 */
    private static final Pattern MOOD = Pattern.compile("^(?:지금|오늘|요즘)?기분(?:이|은)?(?:좀)?(?:어때|어떠|어떻|어떤|좋아|괜찮)");

    /**
     * 질문 → 의도들 (나온 순서, 같은 의도는 한 번). 부정된 조각은 빠지고, 모르는 조각 · 사용법 질문이 하나라도 있으면 NONE.
     * @param name 나현의 표시 이름 (앞의 "나현님은" 같은 호칭을 지우는 데만 쓴다)
     */
    public static Parsed parse(String text, String name) {
        if (text == null || text.isBlank() || text.length() > 300 || addressesSomeoneElse(text, name)) return Parsed.NONE;
        List<Intent> out = new ArrayList<>();
        String emote = null;
        boolean carryYesterday = false;
        for (String part : SPLIT.split(text.strip())) {
            String c = stripAddress(compact(part), name);
            if (c.isEmpty() || ACK.matcher(c).matches()) continue; // "네, 진행해주세요" 의 "네" 처럼 대답만 하는 조각
            if (EXCLUDED.matcher(c).find()) return Parsed.NONE;
            boolean hasYesterday = YESTERDAY_WORD.matcher(c).find();
            // "어제 뭐 드셨고 뭐 하셨어요?": 뒤 조각은 앞의 "어제"를 이어 받는다 (다른 때를 말하면 받지 않음).
            if (!hasYesterday && carryYesterday && !OTHER_TIME.matcher(c).find()) c = "어제" + c;
            carryYesterday = carryYesterday || hasYesterday;
            if (NEGATED.matcher(c).find()) continue;
            Intent intent = intentOf(c);
            if (intent == null) return Parsed.NONE;
            if (intent == Intent.EMOTE && emote == null) emote = emoteOf(c);
            if (!out.contains(intent)) out.add(intent);
        }
        // 출발은 그 말만 있을 때 (다른 질문과 섞이면 모호)
        if (out.contains(Intent.DEPART) && out.size() > 1) return Parsed.NONE;
        return out.isEmpty() ? Parsed.NONE : new Parsed(List.copyOf(out), emote);
    }

    // ── 설정 · 식별 ───────────────────────────────────────
    private final boolean enabled;
    private final UUID operator;
    /** 오퍼레이터 ID 를 비워 두면 누구나 (나현 자신 제외) 진행자가 된다. 값이 있는데 UUID 가 아니면 아무도 아님. */
    private final boolean anyone;
    private final String agentLogin;
    private final JdbcClient db;
    private final Island island;
    private volatile UUID agentId;
    private volatile long agentCheckedAt;
    static final long AGENT_LOOKUP_TTL_MS = 60_000;
    /** 같은 물고기 자랑의 재전달(새로 고침 · 재시도)을 한 번으로 본다: 화면의 자랑 표시 시간. */
    static final long BRAG_DEDUP_MS = 8_000;
    private final Map<UUID,Long> chosenFishing = new HashMap<>();
    private final LinkedHashMap<String,Long> brags = new LinkedHashMap<>();
    private java.util.function.LongSupplier clock = System::currentTimeMillis;

    public AgentDemoInterview(
            @Value("${app.agents.demo-interview.enabled:true}") boolean enabled,
            @Value("${app.agents.demo-interview.operator-player-id:}") String operator,
            @Value("${app.agents.demo-interview.agent-login-id:}") String agentLogin,
            JdbcClient db, Island island) {
        this.enabled = enabled;
        this.operator = parseId(operator);
        this.anyone = operator == null || operator.isBlank();
        this.agentLogin = agentLogin == null || agentLogin.isBlank() ? ScriptedCompanionPolicy.NAHYUN_LOGIN_ID : agentLogin.strip();
        this.db = db;
        this.island = island;
    }
    private static UUID parseId(String raw) {
        if (raw == null || raw.isBlank()) return null;
        try { return UUID.fromString(raw.strip()); } catch (IllegalArgumentException bad) { return null; }
    }
    void clock(java.util.function.LongSupplier value) { clock = value; }

    /** 켜져 있으면 true. */
    public boolean active() { return enabled; }
    /** 오퍼레이터 ID 가 설정돼 있으면 그 사람만, 비어 있으면 누구나 (나현 자신 제외). */
    public boolean operator(UUID player) {
        if (!active() || player == null) return false;
        if (!anyone) return player.equals(operator);
        return !player.equals(agent());
    }
    /** 나현 (에이전트 로그인 ID → 플레이어). 꺼져 있거나 못 찾으면 null — 아무에게도 적용하지 않는다. */
    public UUID agent() {
        if (!active()) return null;
        long now = clock.getAsLong();
        if (agentId != null && now - agentCheckedAt < AGENT_LOOKUP_TTL_MS) return agentId;
        UUID found = db.sql("""
                SELECT p.id FROM players p
                  JOIN auth_identities ai ON ai.account_id=p.account_id AND ai.provider='LOCAL'
                  JOIN agent_cards c ON c.login_id=ai.provider_subject AND c.enabled
                 WHERE c.login_id=?
                """).param(agentLogin).query(UUID.class).optional().orElse(null);
        agentId = found; agentCheckedAt = now;
        return found;
    }
    /** 이 사용자의 이 주민과의 대화에 시연 대사를 쓰는가: 오퍼레이터 → 나현 일 때만. */
    public boolean applies(UUID user, UUID target) {
        if (!operator(user) || target == null) return false;
        return target.equals(agent());
    }

    // ── 시연 상태 (메모리 · 재시작하면 처음부터) ─────────────────
    public synchronized void chooseFishing(UUID agent) { chosenFishing.put(agent, clock.getAsLong()); }
    public synchronized boolean choseFishing(UUID agent) { return chosenFishing.containsKey(agent); }
    /** 시연 초기화: 끝인사로 대화를 끝내면 낚시 선택을 지운다 (다음 시연은 다시 "뭐 하고 싶어요?" 부터). */
    public synchronized void reset(UUID agent) { chosenFishing.remove(agent); }
    /** 같은 자랑(오퍼레이터 · 물고기)이 BRAG_DEDUP_MS 안에 또 오면 false. 다른 물고기 · 시간이 지난 자랑은 새 자랑. */
    synchronized boolean firstBrag(UUID user, UUID fish) {
        long now = clock.getAsLong();
        brags.entrySet().removeIf(e -> now - e.getValue() >= BRAG_DEDUP_MS);
        String key = user + ":" + (fish == null ? UUID.randomUUID() : fish);
        if (brags.containsKey(key)) return false;
        brags.put(key, now);
        return true;
    }

    /** 나현이 실제로 잡아 가진 물고기 중 가장 최근 것 (가방 · 수족관). 없으면 null. 지어내지 않는다. */
    Map<String,Object> latestFish(UUID agent) {
        return db.sql("""
                SELECT f.id,f.species_code,s.name,f.length_cm,s.color,s.shape,f.grade
                  FROM sea_fish_catches f JOIN fish_species s ON s.code=f.species_code
                 WHERE f.player_id=? AND f.status IN ('OWNED','AQUARIUM')
                 ORDER BY f.caught_at DESC,f.id DESC LIMIT 1
                """).param(agent).query((rs, i) -> {
                    Map<String,Object> out = new LinkedHashMap<>();
                    out.put("id", rs.getObject(1, UUID.class)); out.put("speciesCode", rs.getString(2)); out.put("name", rs.getString(3));
                    out.put("lengthCm", rs.getInt(4)); out.put("color", rs.getString(5)); out.put("shape", rs.getString(6));
                    if (rs.getString(7) != null) out.put("grade", rs.getString(7));
                    return out;
                }).optional().orElse(null);
    }
    /**
     * 나현의 물고기 자랑: 가진 물고기가 있으면 기존 자랑 표시(Island.showFish)로 말없이 보여 준다 (2026-11-20: 대사 없음).
     * 없거나 보여 주기가 안 되면(자리 · 잠깐 대기) false.
     */
    boolean brag(UUID agent) {
        var fish = latestFish(agent);
        if (fish == null) return false;
        try { island.showFish(agent, fish); return true; }
        catch (com.ssafy.seoulisland.mvp.ApiProblem notNow) { return false; }
    }
}
