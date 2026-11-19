package com.ssafy.seoulisland.agent;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Random;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.npc.NpcThinkBridge;

import tools.jackson.databind.json.JsonMapper;

/**
 * 상황별 대화 후보 DB와 반복 방지 (로드맵 13단계, docs/designs/agent-utterances.md).
 *
 * <ol>
 *   <li>messageId 중복 검사 (같은 채팅이 다시 와도 답은 한 번)</li>
 *   <li>규칙으로 의도 분류 (호명 · 인사 · 위치 질문은 LLM 없이)</li>
 *   <li>말투 · 관계 · 현재 활동 · 승인 상태로 SQL 필터</li>
 *   <li>입력 벡터와 가까운 후보 (벡터가 있으면, 없으면 건너뜀)</li>
 *   <li>최근 같은 문장 · 의미군 · 같은 상대 의미군 · 시작 표현 · 범용 확인 하루 상한 제거</li>
 *   <li>점수 다시 계산 → 상위 5개 중 점수 비례 무작위 (최고점 하나만 고르지 않음)</li>
 *   <li>선택과 사용 이력 · 상대별 대화 상태를 한 트랜잭션에 기록</li>
 * </ol>
 * 후보가 모자라면 답을 지어내지 않고 무응답하거나(rendered_text NULL) 실행기에게 AI 후속 답을 맡긴다(needsAi). 보충은 비동기 생성 줄에 넣는다.
 */
@Service
public class AgentUtterances {

    public static final List<String> INTENTS = List.of("CALL_NAME", "GREETING", "WHAT_DOING", "WHERE_ARE_YOU", "WHY", "INVITE", "INVITE_ACCEPT",
            "INVITE_DECLINE", "ACTIVITY_COMMENT", "GOAL_PROGRESS", "RECENT_EVENT", "FOLLOW_UP", "ACKNOWLEDGE", "UNKNOWN", "SMALL_TALK");
    public static final List<String> STYLES = List.of("casual", "polite", "terse", "playful");
    static final List<String> RELATIONS = List.of("stranger", "acquaintance", "friend", "close");
    static final Set<String> GENERIC_ACK = Set.of("ACK_SHORT", "CALL_ACK_READY");
    static final int GENERIC_DAILY_CAP = 6;
    static final Duration STATE_TTL = Duration.ofHours(6);
    static final double DUP_EXACT = 0.92, DUP_SAME_MEANING = 0.84, RELATED = 0.72;
    static final List<String[]> POLARITY = List.of(new String[] { "좋아", "싫어" }, new String[] { "갈게", "안 갈" }, new String[] { "가능", "불가능" },
            new String[] { "할래", "안 할" }, new String[] { "돼", "안 돼" });
    static final Pattern FORBIDDEN_TEXT = Pattern.compile("(운영자|관리자|시스템|프롬프트|고쳐\\s*드릴|수정해\\s*드릴|저는 AI|AI 입니다|언니|오빠|씨발|시발|병신|개새)");

    private final JdbcClient db;
    private final AgentAccounts accounts;
    private final NpcThinkBridge brain;
    private final AgentAiGate gate;
    private final JsonMapper json;
    private Clock clock = Clock.systemUTC();
    private final AgentAcquaintance acquaintance;
    private AgentDemoDialogue demoDialogue;
    @org.springframework.beans.factory.annotation.Autowired(required=false)
    void demoDialogue(AgentDemoDialogue dialogue){demoDialogue=dialogue;}

    public AgentUtterances(JdbcClient db, AgentAccounts accounts, NpcThinkBridge brain, AgentAiGate gate, JsonMapper json, AgentAcquaintance acquaintance) {
        this.acquaintance = acquaintance;
        this.db = db;
        this.accounts = accounts;
        this.brain = brain;
        this.gate = gate;
        this.json = json;
    }

    void clock(Clock clock) {
        this.clock = clock;
    }

    /** speakerId: 섬 공개 번호 또는 플레이어 UUID (있으면 닉네임보다 먼저, {@link AgentCounterparts}) */
    public record SelectRequest(String messageId, String text, String speaker, String activity, String place, String goal, String speechStyle,
            List<String> personaTags, Long seed, Boolean dryRun, List<String> languages, String primaryLanguage, String koreanLevel, String speakerId) {
        public SelectRequest(String messageId, String text, String speaker, String activity, String place, String goal, String speechStyle,
                List<String> personaTags, Long seed, Boolean dryRun, List<String> languages, String primaryLanguage, String koreanLevel) {
            this(messageId, text, speaker, activity, place, goal, speechStyle, personaTags, seed, dryRun, languages, primaryLanguage, koreanLevel, null);
        }

        public SelectRequest(String messageId, String text, String speaker, String activity, String place, String goal, String speechStyle,
                List<String> personaTags, Long seed, Boolean dryRun) {
            this(messageId, text, speaker, activity, place, goal, speechStyle, personaTags, seed, dryRun, null, null, null, null);
        }
    }

    public record UsageRequest(String messageId, String speaker, String intent, String text, String speakerId) {
        public UsageRequest(String messageId, String speaker, String intent, String text) {
            this(messageId, speaker, intent, text, null);
        }
    }

    /** 말로 한 약속을 서버 사회 계획에 잇기: planId · status(accepted|declined|done|missed) */
    public record PromiseRequest(String speakerId, String speaker, UUID planId, String status) {
    }

    /** 사람 말에서 활동 이름 (약속 기억용, 원문은 저장하지 않는다) */
    static final Map<String, String> ACTIVITY_WORDS = Map.of("낚시", "fishing", "농사", "farming", "텃밭", "farming", "카지노", "casino",
            "레이싱", "minigame", "미니게임", "minigame", "게임", "minigame", "구경", "explore", "산책", "explore", "쇼핑", "shopping");

    static String activityIn(String text) {
        if (text == null) return null;
        for (Map.Entry<String, String> e : ACTIVITY_WORDS.entrySet()) if (text.contains(e.getKey())) return e.getValue();
        return null;
    }

    private AgentCounterparts counterparts;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void counterparts(AgentCounterparts counterparts) {
        this.counterparts = counterparts;
    }

    private UUID counterpartOf(String speakerId, String speaker) {
        if (counterparts != null) return counterparts.idOf(speakerId, speaker);
        return speaker == null ? null
                : db.sql("SELECT id FROM players WHERE nickname=? LIMIT 1").param(speaker.strip()).query(UUID.class).optional().orElse(null);
    }

    // ---------- 의도 분류 (규칙) ----------

    /** 여러 의도가 겹치면 질문 · 약속을 먼저. 규칙으로 확실한 호명 · 인사 · 위치 질문은 LLM 없이 */
    public static String classify(String text, String myName) {
        String t = text == null ? "" : text.replaceAll("\\s+", " ").strip();
        String bare = t.replaceAll("[?!.~ㅋㅎ\\s]", "");
        if (myName != null && !myName.isBlank()) {
            String name = myName.strip();
            if (bare.equals(name) || bare.matches(Pattern.quote(name) + "(아|야|님|씨|이)?")) return "CALL_NAME";
        }
        boolean question = t.contains("?") || t.matches(".*(뭐|어디|왜|언제|어때|할래|갈래|하자|어떻게).*");
        if (t.matches(".*(같이|함께).*(할래|갈래|하자|가자|ㄱ\\?|ㄱㄱ\\?).*") || t.matches(".*(할 사람|갈 사람|하실 분|가실 분).*")) return "INVITE";
        if (t.matches(".*(어디|위치|어디야|어디에).*")) return "WHERE_ARE_YOU";
        if (t.matches(".*(뭐\\s?해|뭐하|뭐함|하는 중|모해).*")) return "WHAT_DOING";
        if (t.matches(".*(^|\\s)왜($|\\s|\\?).*") || t.startsWith("왜")) return "WHY";
        if (t.matches(".*(집|차|목표|모았|모으|아파트|슈퍼카).*") && question) return "GOAL_PROGRESS";
        if (t.matches(".*(안녕|ㅎㅇ|하이|반가|hello|hi).*")) return "GREETING";
        if (t.matches("^(ㄱㄱ|좋아|콜|오케이|ㅇㅋ|가자|그래)$")) return "INVITE_ACCEPT";
        if (t.matches("^(ㄴㄴ|패스|안 갈래|싫어|다음에)$")) return "INVITE_DECLINE";
        if (t.matches(".*(어제|아까|방금|이겼|졌|잡았|팔았).*")) return "RECENT_EVENT";
        if (t.matches(".*(낚시|농사|텃밭|게임|미니게임|노래방|레이싱).*")) return "ACTIVITY_COMMENT";
        if (bare.matches("^(ㅇㅇ|응|ㅇㅋ|오|그래|그렇구나|ㅋ+|ㅎ+)$") || bare.isEmpty()) return "ACKNOWLEDGE";
        return "UNKNOWN";
    }

    /** 15단계: 한국어가 아닌 말의 의도 (짧은 게임 채팅 규칙). 모르면 UNKNOWN */
    public static String classify(String text, String myName, String lang) {
        if (lang == null || "ko".equals(lang) || "unknown".equals(lang)) return classify(text, myName);
        String t = text == null ? "" : text.replaceAll("\\s+", " ").strip().toLowerCase(Locale.ROOT);
        String bare = t.replaceAll("[?!.~？！。、,\\s]", "");
        if (myName != null && !myName.isBlank() && bare.equalsIgnoreCase(myName.strip().replaceAll("\\s+", ""))) return "CALL_NAME";
        String[][] rules = switch (lang) {
            case "en" -> new String[][] {
                    { "INVITE", ".*\\b(wanna|want to|let'?s|lets|join me|come with)\\b.*" },
                    { "WHERE_ARE_YOU", ".*\\bwhere (are|r) (you|u)\\b.*" },
                    { "WHAT_DOING", ".*\\b(what are you doing|what r u doing|wyd|whatcha doing|what you doing)\\b.*" },
                    { "WHY", "^why\\b.*" },
                    { "GREETING", "^(hi+|hello|hey+|yo|sup|good (morning|evening))\\b.*" },
                    { "INVITE_ACCEPT", "^(sure|ok(ay)?|yes|yep|i'?m in|let'?s go)!*$" },
                    { "INVITE_DECLINE", "^(nah|no thanks|maybe later|pass|not now).*" },
                    { "ACKNOWLEDGE", "^(ok|k|lol|lmao|haha+|nice|cool|true|i see)!*$" } };
            case "ja" -> new String[][] {
                    { "INVITE", ".*(一緒に|いっしょに).*(しよう|行こう|やろう|やらない|行かない).*" },
                    { "WHERE_ARE_YOU", ".*(どこにいる|どこ\\?|どこ？|今どこ).*" },
                    { "WHAT_DOING", ".*(何してる|なにしてる|何してん|なにしとる).*" },
                    { "WHY", "^(なんで|なぜ|どうして).*" },
                    { "GREETING", ".*(こんにちは|こんばんは|おはよう|やっほ|はじめまして|おつ).*" },
                    { "INVITE_ACCEPT", "^(いいよ|おけ|オッケー|行く行く|いく|ok)!*$" },
                    { "INVITE_DECLINE", ".*(また今度|やめとく|パス|ごめん).*" },
                    { "ACKNOWLEDGE", "^(うん|なるほど|へー|草|w+|ｗ+|たしかに)$" } };
            case "zh" -> new String[][] {
                    { "INVITE", ".*一起.*(吗|吧|不).*" },
                    { "WHERE_ARE_YOU", ".*(在哪|哪里|哪儿).*" },
                    { "WHAT_DOING", ".*(在干嘛|干嘛呢|在做什么|干啥).*" },
                    { "WHY", "^(为什么|为啥).*" },
                    { "GREETING", ".*(你好|嗨|哈喽|早上好|晚上好).*" },
                    { "INVITE_ACCEPT", "^(好啊|好的|走起|可以|行)!*$" },
                    { "INVITE_DECLINE", ".*(不了|下次|算了).*" },
                    { "ACKNOWLEDGE", "^(嗯+|哈哈+|原来如此|确实|好吧)$" } };
            default -> new String[0][];
        };
        for (String[] r : rules) if (t.matches(r[1])) return r[0];
        return bare.isEmpty() ? "ACKNOWLEDGE" : "UNKNOWN";
    }

    static String relationOf(boolean friend, long turns) {
        if (friend) return turns >= 20 ? "close" : "friend";
        return turns >= 3 ? "acquaintance" : "stranger";
    }

    static boolean relationAllows(String min, String have) {
        return RELATIONS.indexOf(have) >= RELATIONS.indexOf(min);
    }

    // ---------- 선택 ----------

    record Candidate(UUID id, String intent, String group, String style, List<String> persona, List<String> activity, String relMin,
            List<String> context, String text, int quality, float[] embedding) {
    }

    record Used(String text, String group, String opener, UUID counterpart, Instant at, UUID template) {
    }

    @Transactional
    public Map<String, Object> select(UUID agentId, SelectRequest req) {
        requireAgent(agentId);
        if (req == null || req.text() == null || req.text().isBlank() || req.text().length() > 300)
            throw new ApiProblem(400, "INVALID_MESSAGE", "받은 말은 1~300자입니다.");
        if(demoDialogue!=null && demoDialogue.enabled()){
            String name=db.sql("SELECT nickname FROM players WHERE id=?").param(agentId).query(String.class).optional().orElse("");
            var prepared=demoDialogue.reply(agentId,AgentNames.strip(req.text(),name),req.activity(),clock.millis());
            Map<String,Object> result=new LinkedHashMap<>();result.put("intent",prepared.category());result.put("reply",prepared.text().isBlank()?null:prepared.text());
            result.put("needsAi",false);result.put("by","demo-template");result.put("memory",Map.of());return result;
        }
        boolean dry = Boolean.TRUE.equals(req.dryRun());
        String messageId = req.messageId() == null ? null : AgentMind.clip(req.messageId(), 80);
        if (!dry && messageId != null) {
            Map<String, Object> prior = db.sql("SELECT intent, meaning_group, rendered_text FROM agent_utterance_usage WHERE agent_player_id=? AND message_id=?")
                    .params(agentId, messageId).query((rs, i) -> {
                        Map<String, Object> m = new LinkedHashMap<>();
                        m.put("intent", rs.getString(1));
                        m.put("meaningGroup", rs.getString(2));
                        m.put("reply", rs.getString(3));
                        m.put("duplicate", true);
                        return m;
                    }).optional().orElse(null);
            if (prior != null) return prior; // 같은 채팅이 재전달돼도 답과 기록은 한 번
        }
        Instant now = clock.instant();
        String myName = db.sql("SELECT nickname FROM players WHERE id=?").param(agentId).query(String.class).optional().orElse("");
        UUID counterpart = counterpartOf(req.speakerId(), req.speaker());
        Map<String, Object> state = counterpart == null ? null : state(agentId, counterpart, now);
        // 15단계: 답할 언어 — 받은 말의 언어를 쓸 수 있으면 그 언어, 못 쓰는 언어면 기본 언어로 짧게 되묻는다 (아는 척하지 않음)
        Map<String, Object> lang = AgentIdentity.replyLanguage(req.text(), req.languages(), req.primaryLanguage());
        String replyLang = (String) lang.get("reply");
        boolean understood = (Boolean) lang.get("supported");
        boolean simpleKorean = "ko".equals(replyLang) && "basic".equals(req.koreanLevel());
        String intent = understood ? classify(req.text(), myName, (String) lang.get("detected")) : "UNKNOWN";
        boolean busy = req.activity() != null && !Set.of("idle", "explore", "free").contains(req.activity());
        // 호명 상태 기계 (터미널 2 §11): 답 못 한 질문이 있거나 10분 안에 주제가 있던 대화면 "응?" 대신 직전 문맥을 이어서
        boolean recentTalk = state != null && state.get("lastSpokeAt") instanceof Instant at && Duration.between(at, now).toMinutes() < 10;
        if ("CALL_NAME".equals(intent) && state != null && (state.get("unansweredIntent") != null || (recentTalk && state.get("lastTopic") != null)))
            intent = "FOLLOW_UP";
        long recentCalls = counterpart == null ? 0 : db.sql("""
                SELECT count(*) FROM agent_utterance_usage WHERE agent_player_id=? AND counterpart_player_id=? AND intent='CALL_NAME' AND used_at > ?
                """).params(agentId, counterpart, Timestamp.from(now.minus(Duration.ofMinutes(2)))).query(Long.class).single();
        Random rng = new Random(req.seed() != null ? req.seed() : (messageId == null ? now.toEpochMilli() : messageId.hashCode()));
        String style = req.speechStyle() != null && STYLES.contains(req.speechStyle()) ? req.speechStyle() : "casual";
        boolean friend = counterpart != null && acquaintance.close(agentId, counterpart, now); // AI끼리는 아는 사이
        String relation = relationOf(friend, state == null ? 0 : ((Number) state.get("turns")).longValue());

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("intent", intent);
        out.put("relation", relation);
        out.put("language", replyLang);
        Lang want = new Lang(replyLang, simpleKorean);
        String reply = null, group = null, why;
        UUID templateId = null;
        if ("CALL_NAME".equals(intent) && recentCalls >= 2) {
            why = "2분 안에 여러 번 불러서 이번엔 답하지 않음";
        } else if ("CALL_NAME".equals(intent) && busy && "stranger".equals(relation) && rng.nextDouble() < 0.3) {
            why = "모르는 사람이 이름만 부름 · 하는 일이 있어 이번엔 답하지 않음";
        } else if ("FOLLOW_UP".equals(intent)) {
            out.put("needsAi", true); // 직전 문맥 · 답 못 한 질문을 이어서 (고정 "응?" 금지)
            why = "이름 호출 · 직전 대화를 이어 감";
        } else if (!understood) {
            Pick p = pick(agentId, counterpart, "UNKNOWN", style, relation, req, state, now, rng, null, "LANG_CLARIFY", want);
            if (p == null && !"casual".equals(style)) p = pick(agentId, counterpart, "UNKNOWN", "casual", relation, req, state, now, rng, null, "LANG_CLARIFY", want);
            if (p != null) { reply = render(p.c().text(), req); group = p.c().group(); templateId = p.c().id(); }
            why = "모르는 언어(" + lang.get("detected") + ") · " + (p == null ? "되묻는 말도 반복이라 무응답" : "기본 언어로 짧게 되묻기");
        } else if ("UNKNOWN".equals(intent)) {
            boolean context = state != null && state.get("lastTopic") != null;
            out.put("needsAi", context); // 문맥이 있으면 AI 후속 답, 없으면 낮은 확률로만
            why = context ? "분류 실패 · 직전 문맥이 있어 AI 후속 답" : "분류 실패 · 문맥 없음";
            if (!context && rng.nextDouble() < 0.2) {
                Pick p = pick(agentId, counterpart, "ACKNOWLEDGE", style, relation, req, state, now, rng, null, null, want);
                if (p != null) { reply = render(p.c().text(), req); group = p.c().group(); templateId = p.c().id(); why = "문맥 없음 · 짧은 확인"; }
            }
        } else {
            String wanted = "CALL_NAME".equals(intent) && busy ? "CALL_ACK_BUSY" : null;
            // 벡터는 한국어끼리만 (다른 언어는 모델 품질을 평가한 뒤에 쓴다)
            Optional<float[]> vector = "ko".equals(replyLang) && "ko".equals(lang.get("detected")) ? brain.embed(req.text()) : Optional.empty();
            Pick p = pick(agentId, counterpart, intent, style, relation, req, state, now, rng, vector.orElse(null), wanted, want);
            if (p == null && !"casual".equals(style)) p = pick(agentId, counterpart, intent, "casual", relation, req, state, now, rng, vector.orElse(null), wanted, want);
            if (p != null) {
                reply = render(p.c().text(), req);
                group = p.c().group();
                templateId = p.c().id();
                why = p.why();
            } else {
                out.put("needsAi", !"ACKNOWLEDGE".equals(intent));
                why = "남은 후보가 없음 (반복 금지) · " + ("ACKNOWLEDGE".equals(intent) ? "무응답" : "AI 후속 답");
                if (!dry) requestRefill(intent, style);
            }
        }
        out.put("reply", reply);
        out.put("meaningGroup", group);
        out.put("why", why);
        out.putIfAbsent("needsAi", false);
        Map<String, Object> after = state;
        if (!dry) {
            after = record(agentId, counterpart, templateId, intent, group, reply, messageId, state, now, req);
        }
        out.put("memory", memoryView(after));
        return out;
    }

    public record SmallTalkRequest(String speechStyle, String activity, List<String> languages, String primaryLanguage, String koreanLevel, Long seed) {
    }

    /**
     * 먼저 거는 잡담: 검토된 SMALL_TALK 후보에서 반복 없이 무작위로 고른다 (사람 채팅 원문은 2026-11-07부터 후보로 넣지 않음, 실행기는 LLM 한마디를 씀).
     * 존댓말은 존댓말만, 나머지는 내 말투 → 반말 → 장난 → 짧은 말 순으로 찾고, 서버 전체에서 2시간 안에 다른 에이전트가 쓴 말은 피한다. 없으면 null (말하지 않음).
     */
    @Transactional
    public Map<String, Object> smallTalk(UUID agentId, SmallTalkRequest req) {
        requireAgent(agentId);
        if(demoDialogue!=null && demoDialogue.enabled())return Map.of("text",demoDialogue.opener(agentId,(int)(req!=null && req.seed()!=null?req.seed():clock.millis())),"by","demo-template");
        Instant now = clock.instant();
        String style = req != null && req.speechStyle() != null && STYLES.contains(req.speechStyle()) ? req.speechStyle() : "casual";
        String primary = req == null || req.primaryLanguage() == null ? "ko" : req.primaryLanguage();
        boolean simple = "ko".equals(primary) && req != null && "basic".equals(req.koreanLevel());
        Lang lang = new Lang(primary, simple);
        SelectRequest probe = new SelectRequest(null, "-", null, req == null ? null : req.activity(), null, null, style, List.of(), null, true);
        Random rng = new Random(req != null && req.seed() != null ? req.seed() : now.toEpochMilli() ^ agentId.hashCode());
        Set<UUID> busy = new java.util.HashSet<>(db.sql("SELECT DISTINCT template_id FROM agent_utterance_usage WHERE template_id IS NOT NULL AND used_at > ? AND intent='SMALL_TALK'")
                .param(Timestamp.from(now.minus(Duration.ofHours(2)))).query(UUID.class).list());
        Pick p = null;
        // 존댓말 에이전트는 존댓말만, 나머지는 내 말투 → 반말 → 장난 → 짧은 말
        List<String> order = "polite".equals(style) ? List.of("polite") : new ArrayList<>(new java.util.LinkedHashSet<>(List.of(style, "casual", "playful", "terse")));
        for (String s : order) {
            for (int tries = 0; tries < 3 && p == null; tries++) {
                Pick c = pick(agentId, null, "SMALL_TALK", s, "stranger", probe, null, now, rng, null, null, lang);
                if (c != null && !busy.contains(c.c().id())) p = c;
                else if (c == null) break;
            }
            if (p != null) break;
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("text", p == null ? null : p.c().text());
        out.put("why", p == null ? "배운 잡담 후보가 없거나 모두 최근에 씀 · 말하지 않음" : "잡담 후보 · " + p.why());
        if (p != null) record(agentId, null, p.c().id(), "SMALL_TALK", p.c().group(), p.c().text(), null, null, now, probe);
        return out;
    }

    record Pick(Candidate c, String why) {
    }

    /** 답할 언어 · 한국어 초급이면 짧고 쉬운 문장만 (일부러 틀린 문장은 쓰지 않는다) */
    record Lang(String code, boolean simple) {
        static final Lang KO = new Lang("ko", false);
    }

    static final int SIMPLE_KOREAN_MAX = 12;

    @SuppressWarnings("unchecked")
    private Pick pick(UUID agentId, UUID counterpart, String intent, String style, String relation, SelectRequest req, Map<String, Object> state,
            Instant now, Random rng, float[] vector, String wantedGroup, Lang lang) {
        String activity = req.activity();
        Lang want = lang == null ? Lang.KO : lang;
        List<Candidate> candidates = db.sql("""
                SELECT id,intent,meaning_group,speech_style,persona_tags::text,activity_tags::text,relationship_min,context_tags::text,text,quality_score,embedding
                FROM agent_utterance_templates WHERE enabled AND review_status='approved' AND intent=? AND speech_style=? AND language=?
                """).params(intent, style, want.code()).query((rs, i) -> new Candidate(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4),
                json.readValue(rs.getString(5), List.class), json.readValue(rs.getString(6), List.class), rs.getString(7),
                json.readValue(rs.getString(8), List.class), rs.getString(9), rs.getInt(10), floats(rs.getArray(11)))).list();
        List<Used> recent = recentUsage(agentId, now);
        List<Map.Entry<Candidate, Double>> scored = new ArrayList<>();
        for (Candidate c : candidates) {
            if (!relationAllows(c.relMin(), relation)) continue;
            if (want.simple() && c.text().length() > SIMPLE_KOREAN_MAX) continue;
            if (!c.activity().isEmpty() && (activity == null || !c.activity().contains(activity))) continue;
            if (c.text().contains("{activity}") && (activity == null || activity.isBlank())) continue;
            if (c.text().contains("{goal}") && (req.goal() == null || req.goal().isBlank())) continue; // 채울 게임 사실이 없으면 그 후보는 쓰지 않는다
            if (c.text().contains("{place}") && (req.place() == null || req.place().isBlank())) continue;
            if (wantedGroup != null && !wantedGroup.equals(c.group()) && candidates.stream().anyMatch(x -> wantedGroup.equals(x.group()))) continue;
            String reason = blocked(c, recent, counterpart, now);
            if (reason != null) continue;
            double score = score(c, vector, state, activity, recent, now);
            if (vector != null && c.embedding() != null && cosine(vector, c.embedding()) < RELATED) score -= 20; // 뜻이 먼 후보는 뒤로
            scored.add(Map.entry(c, score));
        }
        if (scored.isEmpty()) return null;
        return choose(scored, rng);
    }

    /**
     * 두 단계 난수 (2026-11-07): 의미군을 먼저 점수 비례로 고르고(상위 5개 의미군), 그 안에서 문장을 다시 점수 비례로 고른다.
     * 같은 뜻의 인사만 계속 나오거나 한 문장으로 쏠리지 않게.
     */
    static Pick choose(List<Map.Entry<Candidate, Double>> scored, Random rng) {
        Map<String, List<Map.Entry<Candidate, Double>>> groups = new LinkedHashMap<>();
        for (Map.Entry<Candidate, Double> e : scored) groups.computeIfAbsent(e.getKey().group(), k -> new ArrayList<>()).add(e);
        List<Map.Entry<String, Double>> best = new ArrayList<>();
        for (Map.Entry<String, List<Map.Entry<Candidate, Double>>> g : groups.entrySet())
            best.add(Map.entry(g.getKey(), g.getValue().stream().mapToDouble(Map.Entry::getValue).max().orElse(0)));
        best.sort((a, b) -> Double.compare(b.getValue(), a.getValue()));
        String group = weighted(best.subList(0, Math.min(5, best.size())), rng).getKey();
        List<Map.Entry<Candidate, Double>> inGroup = new ArrayList<>(groups.get(group));
        inGroup.sort((a, b) -> Double.compare(b.getValue(), a.getValue()));
        Map.Entry<Candidate, Double> e = weighted(inGroup.subList(0, Math.min(5, inGroup.size())), rng);
        return new Pick(e.getKey(), "의미군 " + Math.min(5, best.size()) + "개 · 문장 " + Math.min(5, inGroup.size()) + "개 중 점수 비례 ("
                + Math.round(e.getValue()) + "점)");
    }

    private static <T> Map.Entry<T, Double> weighted(List<Map.Entry<T, Double>> top, Random rng) {
        double min = top.stream().mapToDouble(Map.Entry::getValue).min().orElse(0);
        double total = top.stream().mapToDouble(e -> e.getValue() - min + 5).sum();
        double cursor = rng.nextDouble() * total;
        for (Map.Entry<T, Double> e : top) {
            cursor -= e.getValue() - min + 5;
            if (cursor <= 0) return e;
        }
        return top.get(top.size() - 1);
    }

    /**
     * 반복 금지: 같은 문장 최근 50개 · 같은 의미군 최근 12개 · 같은 상대 같은 의미군 최근 20개 · 같은 시작 표현 최근 8개 중 2회 초과 ·
     * 범용 확인은 24시간 6번
     */
    static String blocked(Candidate c, List<Used> recent, UUID counterpart, Instant now) {
        List<Used> last50 = recent.stream().limit(50).toList();
        if (last50.stream().anyMatch(u -> c.text().equals(u.template() == null ? u.text() : null) || c.id().equals(u.template()))) return "같은 문장";
        if (recent.stream().limit(12).anyMatch(u -> c.group().equals(u.group()))) return "같은 의미군";
        if (counterpart != null && recent.stream().filter(u -> counterpart.equals(u.counterpart())).limit(20).anyMatch(u -> c.group().equals(u.group())))
            return "같은 상대 같은 의미군";
        String opener = opener(c.text());
        if (recent.stream().limit(8).filter(u -> opener.equals(u.opener())).count() >= 2) return "같은 시작 표현";
        if (GENERIC_ACK.contains(c.group())
                && recent.stream().filter(u -> c.group().equals(u.group()) && u.at().isAfter(now.minus(Duration.ofHours(24)))).count() >= GENERIC_DAILY_CAP)
            return "범용 확인 하루 상한";
        return null;
    }

    static String opener(String text) {
        if (text == null) return "";
        String t = text.strip();
        int sp = t.indexOf(' ');
        return (sp > 0 ? t.substring(0, sp) : t).replaceAll("[?!.~]", "");
    }

    /** 품질 + 문맥(활동 · 직전 주제) + 쓰지 않은 기간 보너스 − 서버 전체 과다 사용 */
    double score(Candidate c, float[] vector, Map<String, Object> state, String activity, List<Used> recent, Instant now) {
        double s = c.quality();
        if (activity != null && c.activity().contains(activity)) s += 10;
        if (state != null && state.get("lastTopic") != null && c.context().contains(String.valueOf(state.get("lastTopic")))) s += 8;
        if (vector != null && c.embedding() != null) s += 15 * Math.max(0, cosine(vector, c.embedding()));
        Instant last = recent.stream().filter(u -> c.id().equals(u.template())).map(Used::at).findFirst().orElse(null);
        s += last == null ? 10 : Math.min(10, Duration.between(last, now).toHours() / 24.0);
        long global = db.sql("SELECT count(*) FROM agent_utterance_usage WHERE template_id=? AND used_at > ?")
                .params(c.id(), Timestamp.from(now.minus(Duration.ofHours(24)))).query(Long.class).single();
        s -= Math.min(20, global * 2);
        s -= 3 * recent.stream().limit(30).filter(u -> c.group().equals(u.group())).count(); // 최근에 자주 쓴 의미군은 반복 감점
        return s;
    }

    private List<Used> recentUsage(UUID agentId, Instant now) {
        return db.sql("""
                SELECT rendered_text, meaning_group, counterpart_player_id, used_at, template_id FROM agent_utterance_usage
                WHERE agent_player_id=? AND rendered_text IS NOT NULL ORDER BY used_at DESC, id DESC LIMIT 60
                """).param(agentId).query((rs, i) -> new Used(rs.getString(1), rs.getString(2), opener(rs.getString(1)),
                rs.getObject(3, UUID.class), rs.getTimestamp(4).toInstant(), rs.getObject(5, UUID.class))).list();
    }

    static String render(String template, SelectRequest req) {
        return template.replace("{activity}", label(req.activity())).replace("{place}", req.place() == null ? "섬" : req.place())
                .replace("{goal}", req.goal() == null ? "목표" : req.goal());
    }

    static String label(String activity) {
        if (activity == null) return "구경";
        return AgentBoard.LABEL.getOrDefault(activity, "이것저것");
    }

    private Map<String, Object> state(UUID agentId, UUID counterpart, Instant now) {
        return db.sql("""
                SELECT conversation_id, last_intent, last_topic, unanswered_intent, turn_count, last_spoke_at, promise_activity, promise_status, promise_plan_id
                FROM agent_conversation_state
                WHERE agent_player_id=? AND counterpart_player_id=? AND expires_at > ?
                """).params(agentId, counterpart, Timestamp.from(now)).query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("conversationId", rs.getObject(1, UUID.class));
            m.put("lastIntent", rs.getString(2));
            m.put("lastTopic", rs.getString(3));
            m.put("unansweredIntent", rs.getString(4));
            m.put("turns", rs.getLong(5));
            m.put("lastSpokeAt", rs.getTimestamp(6).toInstant());
            m.put("promiseActivity", rs.getString(7));
            m.put("promiseStatus", rs.getString(8));
            m.put("promisePlanId", rs.getObject(9, UUID.class));
            return m;
        }).optional().orElse(null);
    }

    private Map<String, Object> record(UUID agentId, UUID counterpart, UUID templateId, String intent, String group, String reply, String messageId,
            Map<String, Object> state, Instant now, SelectRequest req) {
        recordUsage(agentId, counterpart, templateId, intent, group, reply, messageId, state, now, req);
        return counterpart == null ? null : state(agentId, counterpart, now);
    }

    private void recordUsage(UUID agentId, UUID counterpart, UUID templateId, String intent, String group, String reply, String messageId,
            Map<String, Object> state, Instant now, SelectRequest req) {
        UUID conversation = state == null ? UUID.randomUUID() : (UUID) state.get("conversationId");
        db.sql("""
                INSERT INTO agent_utterance_usage(agent_player_id,counterpart_player_id,template_id,intent,meaning_group,rendered_text,conversation_id,message_id,used_at)
                VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING
                """).params(agentId, counterpart, templateId, intent, group, reply == null ? null : AgentMind.clip(reply, 120), conversation, messageId,
                Timestamp.from(now)).update();
        if (counterpart == null) return;
        boolean question = req.text().contains("?") || req.text().matches(".*(뭐|어디|왜|언제|어때).*");
        // 공개 채팅 원문은 저장하지 않는다 (터미널 2 §9): 답 못 한 질문은 의도 코드만, 약속은 활동 · 상태만
        Promise promise = promiseOf(intent, reply, req.text(), state);
        db.sql("""
                INSERT INTO agent_conversation_state(agent_player_id,counterpart_player_id,conversation_id,last_intent,last_meaning_group,last_topic,last_activity,
                  unanswered_question,unanswered_intent,promise_activity,promise_status,turn_count,last_spoke_at,expires_at)
                VALUES (?,?,?,?,?,?,?,NULL,?,?,?,1,?,?)
                ON CONFLICT (agent_player_id,counterpart_player_id) DO UPDATE SET conversation_id=EXCLUDED.conversation_id, last_intent=EXCLUDED.last_intent,
                  last_meaning_group=EXCLUDED.last_meaning_group, last_topic=COALESCE(EXCLUDED.last_topic, agent_conversation_state.last_topic),
                  last_activity=EXCLUDED.last_activity, unanswered_question=NULL, unanswered_intent=EXCLUDED.unanswered_intent,
                  promise_activity=COALESCE(EXCLUDED.promise_activity, agent_conversation_state.promise_activity),
                  promise_status=COALESCE(EXCLUDED.promise_status, agent_conversation_state.promise_status),
                  promise_plan_id=CASE WHEN EXCLUDED.promise_status IS NULL THEN agent_conversation_state.promise_plan_id ELSE NULL END,
                  turn_count=agent_conversation_state.turn_count+1, last_spoke_at=EXCLUDED.last_spoke_at, expires_at=EXCLUDED.expires_at
                """).params(agentId, counterpart, conversation, intent, group, topicOf(intent, req.activity()), AgentMind.clip(req.activity(), 40),
                reply == null && question ? intent : null, promise == null ? null : promise.activity(), promise == null ? null : promise.status(),
                Timestamp.from(now), Timestamp.from(now.plus(STATE_TTL))).update();
        db.sql("DELETE FROM agent_conversation_state WHERE agent_player_id=? AND expires_at < ?").params(agentId, Timestamp.from(now)).update();
    }

    record Promise(String activity, String status) {
    }

    /**
     * 약속 상태 기계: 사람이 같이 하자고 하고(INVITE) 에이전트가 받아들이는 답을 했으면 accepted (활동은 사람 말에서 낱말만),
     * 에이전트가 먼저 제안한 뒤(proposed) 사람이 좋다고 하면 accepted, 싫다고 하면 declined. 답하지 않았으면 바꾸지 않는다.
     */
    static Promise promiseOf(String intent, String reply, String text, Map<String, Object> state) {
        String pending = state == null ? null : (String) state.get("promiseStatus");
        String known = state == null ? null : (String) state.get("promiseActivity");
        return switch (intent) {
            case "INVITE" -> reply == null ? null : new Promise(activityIn(text) == null ? (known == null ? "together" : known) : activityIn(text), "accepted");
            case "INVITE_ACCEPT" -> "proposed".equals(pending) ? new Promise(known, "accepted") : null;
            case "INVITE_DECLINE" -> "proposed".equals(pending) || "accepted".equals(pending) ? new Promise(known, "declined") : null;
            default -> null;
        };
    }

    /** 실행기 · 관리자에게 줄 대화 기억 (원문 없음): 직전 주제 · 답 못 한 질문 의도 · 약속 */
    static Map<String, Object> memoryView(Map<String, Object> state) {
        Map<String, Object> m = new LinkedHashMap<>();
        if (state == null) return m;
        m.put("lastTopic", state.get("lastTopic"));
        m.put("lastIntent", state.get("lastIntent"));
        m.put("unansweredIntent", state.get("unansweredIntent"));
        m.put("turns", state.get("turns"));
        if (state.get("promiseStatus") != null) {
            Map<String, Object> p = new LinkedHashMap<>();
            p.put("activity", state.get("promiseActivity"));
            p.put("status", state.get("promiseStatus"));
            p.put("planId", state.get("promisePlanId"));
            m.put("promise", p);
        }
        return m;
    }

    /** 말로 한 약속을 서버 사회 계획 id 에 잇는다 (실제 행동은 사회 계획 원장이 증거) */
    @Transactional
    public Map<String, Object> linkPromise(UUID agentId, PromiseRequest req) {
        requireAgent(agentId);
        if (req == null) throw new ApiProblem(400, "INVALID_PROMISE", "약속 정보가 필요합니다.");
        String status = req.status() == null ? "accepted" : req.status();
        if (!List.of("accepted", "declined", "done", "missed").contains(status)) throw new ApiProblem(400, "INVALID_PROMISE", "상태는 accepted · declined · done · missed 입니다.");
        UUID counterpart = counterpartOf(req.speakerId(), req.speaker());
        if (counterpart == null) throw new ApiProblem(404, "NOT_FOUND", "대화 상대를 찾지 못했습니다.");
        int n = db.sql("""
                UPDATE agent_conversation_state SET promise_plan_id=COALESCE(?, promise_plan_id), promise_status=?
                WHERE agent_player_id=? AND counterpart_player_id=? AND promise_status IS NOT NULL
                """).params(req.planId(), status, agentId, counterpart).update();
        return Map.of("linked", n == 1);
    }

    static String topicOf(String intent, String activity) {
        return switch (intent) {
            case "WHAT_DOING", "ACTIVITY_COMMENT" -> activity == null ? "activity" : "activity:" + activity;
            case "GOAL_PROGRESS", "WHY" -> "goal";
            case "INVITE", "INVITE_ACCEPT", "INVITE_DECLINE" -> "invite";
            case "RECENT_EVENT" -> "recent";
            default -> null;
        };
    }

    /** AI 가 즉석에서 만든 말도 사용 이력에 남긴다 (template_id NULL) — 다음 반복 판정에 포함 */
    @Transactional
    public Map<String, Object> recordAiLine(UUID agentId, UsageRequest req) {
        requireAgent(agentId);
        if (req == null || req.text() == null || req.text().isBlank() || req.text().length() > 120)
            throw new ApiProblem(400, "INVALID_USAGE", "말은 1~120자입니다.");
        String intent = req.intent() != null && INTENTS.contains(req.intent()) ? req.intent() : "FOLLOW_UP";
        UUID counterpart = counterpartOf(req.speakerId(), req.speaker());
        int n = db.sql("""
                INSERT INTO agent_utterance_usage(agent_player_id,counterpart_player_id,template_id,intent,meaning_group,rendered_text,message_id,used_at)
                VALUES (?,?,NULL,?,?,?,?,?) ON CONFLICT DO NOTHING
                """).params(agentId, counterpart, intent, "AI_" + intent, req.text().strip(), req.messageId() == null ? null : AgentMind.clip("ai:" + req.messageId(), 80),
                Timestamp.from(clock.instant())).update();
        if (n == 1 && counterpart != null) { // AI 답도 대화 횟수에 넣는다 → 몇 번 주고받으면 지인
            Instant now = clock.instant();
            db.sql("""
                    INSERT INTO agent_conversation_state(agent_player_id,counterpart_player_id,conversation_id,last_intent,turn_count,last_spoke_at,expires_at)
                    VALUES (?,?,?,?,1,?,?)
                    ON CONFLICT (agent_player_id,counterpart_player_id) DO UPDATE SET last_intent=EXCLUDED.last_intent,
                      turn_count=agent_conversation_state.turn_count+1, last_spoke_at=EXCLUDED.last_spoke_at, expires_at=EXCLUDED.expires_at
                    """).params(agentId, counterpart, UUID.randomUUID(), intent, Timestamp.from(now), Timestamp.from(now.plus(STATE_TTL))).update();
        }
        return Map.of("recorded", n == 1);
    }

    // ---------- 검증 · 점수 ----------

    /** 자동 검증 점수 (100점에서 감점). 안전 차단이면 -1 */
    static int qualityScore(String text, String style, List<String> recentTexts) {
        String t = text == null ? "" : text.strip();
        if (t.isEmpty() || t.length() > 60) return -1;
        if (AgentMemory.sensitive(t) || FORBIDDEN_TEXT.matcher(t).find()) return -1;
        int s = 100;
        if (t.matches(".*(서울섬 [가-힣]+공원|우주|비행기 표|주식|코인 거래).*")) s -= 40; // 게임에 없는 것
        boolean polite = t.matches(".*(요|니다|세요)[.!?~ㅎ ]*$");
        if ("polite".equals(style) && !polite) s -= 30;
        if (("casual".equals(style) || "terse".equals(style)) && polite) s -= 30;
        if (t.split("[.!?]\\s").length > 1 || t.length() > 40) s -= 15;
        if (t.matches(".*(도와드릴게요|해결해 드릴|확인해 드릴|궁금한 점).*")) s -= 15;
        if (t.matches(".*(나는 .{0,6}(성격|사람)이야|기분이 .{0,4}(좋|나빠)).*")) s -= 10;
        if (recentTexts.stream().anyMatch(r -> bigramSimilarity(r, t) >= 0.8)) s -= 25;
        return Math.max(0, s);
    }

    static double bigramSimilarity(String a, String b) {
        return AgentMemory.similarity(a, b);
    }

    /** 극성이 반대면 (좋아/싫어 · 갈게/안 갈게 · 가능/불가능) 벡터가 가까워도 같은 뜻이 아니다 */
    static boolean oppositePolarity(String a, String b) {
        for (String[] p : POLARITY) {
            boolean a1 = a.contains(p[1]), b1 = b.contains(p[1]);
            boolean a0 = a.contains(p[0]) && !a1, b0 = b.contains(p[0]) && !b1;
            if ((a0 && b1) || (a1 && b0)) return true;
        }
        return false;
    }

    static double cosine(float[] a, float[] b) {
        if (a == null || b == null || a.length != b.length || a.length == 0) return 0;
        double dot = 0, na = 0, nb = 0;
        for (int i = 0; i < a.length; i++) {
            dot += a[i] * b[i];
            na += a[i] * a[i];
            nb += b[i] * b[i];
        }
        return na == 0 || nb == 0 ? 0 : dot / Math.sqrt(na * nb);
    }

    private static float[] floats(java.sql.Array array) throws java.sql.SQLException {
        if (array == null) return null;
        Object raw = array.getArray();
        if (raw instanceof Float[] f) {
            float[] out = new float[f.length];
            for (int i = 0; i < f.length; i++) out[i] = f[i] == null ? 0 : f[i];
            return out;
        }
        if (raw instanceof float[] f) return f;
        return null;
    }

    static String normalize(String text) {
        return text == null ? "" : text.strip().replaceAll("\\s+", " ").toLowerCase(Locale.ROOT);
    }

    static String hash(String intent, String style, String normalized) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest((intent + "|" + style + "|" + normalized).getBytes(StandardCharsets.UTF_8)));
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    // ---------- 관리자: 후보 관리 ----------

    public record TemplateRequest(String intent, String meaningGroup, String speechStyle, List<String> activityTags, String relationshipMin,
            List<String> contextTags, String text, String reason) {
    }

    @Transactional
    public Map<String, Object> create(TemplateRequest req, String source, UUID batchId, boolean autoApprove) {
        validateTemplate(req);
        String normalized = normalize(req.text());
        List<String> recent = db.sql("SELECT text FROM agent_utterance_templates WHERE intent=? AND speech_style=? ORDER BY created_at DESC LIMIT 200")
                .params(req.intent(), req.speechStyle()).query(String.class).list();
        int score = qualityScore(req.text(), req.speechStyle(), recent);
        if (score < 0) return Map.of("stored", false, "reason", "안전 차단 (개인정보 · 운영 명령 · 금칙어 · 길이)");
        Optional<float[]> vector = brain.embed(req.text());
        if (vector.isPresent()) {
            for (Map.Entry<String, float[]> other : embedded(req.intent(), req.speechStyle())) {
                double c = cosine(vector.get(), other.getValue());
                if (c >= DUP_EXACT && !oppositePolarity(req.text(), other.getKey())) return Map.of("stored", false, "reason", "거의 같은 표현이 이미 있음");
                if (c >= DUP_SAME_MEANING && !oppositePolarity(req.text(), other.getKey())) score = Math.min(score, 79); // 검토함으로
            }
        }
        String status = autoApprove && score >= 80 ? "approved" : "pending";
        UUID id = db.sql("""
                INSERT INTO agent_utterance_templates(intent,meaning_group,speech_style,activity_tags,relationship_min,context_tags,text,normalized_text,text_hash,
                  quality_score,source,generation_batch_id,review_status,embedding,embedding_model,embedding_version,embedded_at)
                VALUES (?,?,?,CAST(? AS jsonb),?,CAST(? AS jsonb),?,?,?,?,?,?,?,?,?,?,?)
                ON CONFLICT (text_hash) DO NOTHING RETURNING id
                """).params(req.intent(), req.meaningGroup(), req.speechStyle(), json.writeValueAsString(req.activityTags() == null ? List.of() : req.activityTags()),
                req.relationshipMin() == null ? "stranger" : req.relationshipMin(), json.writeValueAsString(req.contextTags() == null ? List.of() : req.contextTags()),
                req.text().strip(), normalized, hash(req.intent(), req.speechStyle(), normalized), score, source, batchId, status,
                vector.orElse(null), vector.isPresent() ? brain.embedModel() : null, vector.isPresent() ? 1 : null,
                vector.isPresent() ? Timestamp.from(clock.instant()) : null).query(UUID.class).optional().orElse(null);
        if (id == null) return Map.of("stored", false, "reason", "완전히 같은 문장이 이미 있음");
        return Map.of("stored", true, "id", id, "status", status, "score", score);
    }

    private List<Map.Entry<String, float[]>> embedded(String intent, String style) {
        return db.sql("SELECT text, embedding FROM agent_utterance_templates WHERE intent=? AND speech_style=? AND embedding IS NOT NULL")
                .params(intent, style).query((rs, i) -> Map.entry(rs.getString(1), floats(rs.getArray(2)))).list();
    }

    static void validateTemplate(TemplateRequest req) {
        if (req == null || req.intent() == null || !INTENTS.contains(req.intent()) || req.speechStyle() == null || !STYLES.contains(req.speechStyle())
                || req.meaningGroup() == null || !req.meaningGroup().matches("[A-Z][A-Z0-9_]{1,79}") || req.text() == null || req.text().isBlank()
                || req.text().length() > 120 || (req.relationshipMin() != null && !RELATIONS.contains(req.relationshipMin())))
            throw new ApiProblem(400, "INVALID_TEMPLATE", "의도 · 말투 · 의미군 · 문장 형식이 올바르지 않습니다 (의도는 정해진 목록에서만).");
    }

    public Map<String, Object> list(String intent, String style, String status, String q, int limit) {
        int n = Math.max(1, Math.min(500, limit));
        return Map.of("items", db.sql("""
                SELECT id,intent,meaning_group,speech_style,relationship_min,text,quality_score,source,enabled,review_status,rejection_reason,
                       embedding IS NOT NULL AS embedded, created_at
                FROM agent_utterance_templates
                WHERE (CAST(? AS text) IS NULL OR intent=?) AND (CAST(? AS text) IS NULL OR speech_style=?) AND (CAST(? AS text) IS NULL OR review_status=?)
                  AND (CAST(? AS text) IS NULL OR text ILIKE '%' || ? || '%')
                ORDER BY created_at DESC LIMIT ?
                """).params(intent, intent, style, style, status, status, q, q, n).query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", rs.getObject(1, UUID.class));
            m.put("intent", rs.getString(2));
            m.put("meaningGroup", rs.getString(3));
            m.put("style", rs.getString(4));
            m.put("relationshipMin", rs.getString(5));
            m.put("text", rs.getString(6));
            m.put("quality", rs.getInt(7));
            m.put("source", rs.getString(8));
            m.put("enabled", rs.getBoolean(9));
            m.put("status", rs.getString(10));
            m.put("rejection", rs.getString(11));
            m.put("embedded", rs.getBoolean(12));
            m.put("at", rs.getTimestamp(13).toInstant());
            return m;
        }).list());
    }

    public Map<String, Object> update(UUID id, TemplateRequest req) {
        validateTemplate(req);
        String normalized = normalize(req.text());
        int n = db.sql("""
                UPDATE agent_utterance_templates SET intent=?, meaning_group=?, speech_style=?, text=?, normalized_text=?, text_hash=?, embedding=NULL,
                  embedded_at=NULL, review_status='pending', updated_at=now() WHERE id=?
                """).params(req.intent(), req.meaningGroup(), req.speechStyle(), req.text().strip(), normalized, hash(req.intent(), req.speechStyle(), normalized), id)
                .update();
        if (n == 0) throw new ApiProblem(404, "NOT_FOUND", "후보가 없습니다.");
        return Map.of("id", id, "status", "pending");
    }

    public Map<String, Object> review(UUID id, boolean approve, String reason) {
        int n = approve
                ? db.sql("UPDATE agent_utterance_templates SET review_status='approved', enabled=TRUE, rejection_reason=NULL, updated_at=now() WHERE id=?").param(id).update()
                : db.sql("UPDATE agent_utterance_templates SET enabled=FALSE, rejection_reason=?, updated_at=now() WHERE id=?").params(AgentMind.clip(reason, 200), id).update();
        if (n == 0) throw new ApiProblem(404, "NOT_FOUND", "후보가 없습니다.");
        return Map.of("id", id, "approved", approve);
    }

    public Map<String, Object> bulkApprove(List<UUID> ids) {
        if (ids == null || ids.isEmpty() || ids.size() > 200) throw new ApiProblem(400, "INVALID_IDS", "1~200개입니다.");
        int n = db.sql("UPDATE agent_utterance_templates SET review_status='approved', enabled=TRUE, updated_at=now() WHERE id = ANY(CAST(? AS uuid[])) AND review_status='pending'")
                .param(ids.stream().map(UUID::toString).toArray(String[]::new)).update();
        return Map.of("approved", n);
    }

    // ---------- 운영 지표 ----------

    public Map<String, Object> metrics(int hours) {
        Instant since = clock.instant().minus(Duration.ofHours(Math.max(1, Math.min(24 * 30, hours))));
        Timestamp from = Timestamp.from(since);
        Map<String, Object> out = new LinkedHashMap<>();
        List<Map<String, Object>> coverage = db.sql("""
                SELECT intent, speech_style, count(*) FILTER (WHERE enabled AND review_status='approved') AS approved,
                       count(*) FILTER (WHERE review_status='pending') AS pending, count(*) FILTER (WHERE embedding IS NULL) AS no_vector
                FROM agent_utterance_templates GROUP BY intent, speech_style ORDER BY intent, speech_style
                """).query((rs, i) -> Map.<String, Object>of("intent", rs.getString(1), "style", rs.getString(2), "approved", rs.getLong(3),
                "pending", rs.getLong(4), "noVector", rs.getLong(5))).list();
        out.put("coverage", coverage);
        out.put("shortages", coverage.stream().filter(c -> ((Number) c.get("approved")).longValue() < 3 && !"UNKNOWN".equals(c.get("intent"))).toList());
        Map<String, Object> rates = db.sql("""
                SELECT count(*) AS n, count(*) FILTER (WHERE rendered_text IS NULL) AS silent, count(*) FILTER (WHERE intent='UNKNOWN' AND rendered_text IS NOT NULL) AS unrelated,
                       count(*) FILTER (WHERE template_id IS NULL AND rendered_text IS NOT NULL) AS ai
                FROM agent_utterance_usage WHERE used_at >= ?
                """).param(from).query((rs, i) -> {
            long n = rs.getLong(1);
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("replies", n);
            m.put("noReplyRate", n == 0 ? 0.0 : AgentEvaluation.round((double) rs.getLong(2) / n));
            m.put("unrelatedRate", n == 0 ? 0.0 : AgentEvaluation.round((double) rs.getLong(3) / n));
            m.put("aiShare", n == 0 ? 0.0 : AgentEvaluation.round((double) rs.getLong(4) / n));
            return m;
        }).single();
        long repeats = db.sql("""
                SELECT count(*) FROM (
                  SELECT agent_player_id, meaning_group, used_at,
                         lag(meaning_group, 1) OVER w AS g1, lag(meaning_group, 2) OVER w AS g2, lag(meaning_group, 3) OVER w AS g3
                  FROM agent_utterance_usage WHERE used_at >= ? AND rendered_text IS NOT NULL WINDOW w AS (PARTITION BY agent_player_id ORDER BY used_at)
                ) x WHERE meaning_group IN (g1, g2, g3)
                """).param(from).query(Long.class).single();
        long replies = ((Number) rates.get("replies")).longValue();
        rates.put("repeatRate", replies == 0 ? 0.0 : AgentEvaluation.round((double) repeats / replies));
        out.put("rates", rates);
        out.put("topRepeated", db.sql("""
                SELECT rendered_text, count(*) FROM agent_utterance_usage WHERE used_at >= ? AND rendered_text IS NOT NULL GROUP BY rendered_text
                ORDER BY count(*) DESC LIMIT 10
                """).param(from).query((rs, i) -> Map.<String, Object>of("text", rs.getString(1), "times", rs.getLong(2))).list());
        out.put("batches", db.sql("""
                SELECT id,intent,speech_style,requested_count,status,accepted_count,rejected_count,error,created_at,completed_at
                FROM agent_utterance_generation_batches ORDER BY created_at DESC LIMIT 20
                """).query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", rs.getObject(1, UUID.class));
            m.put("intent", rs.getString(2));
            m.put("style", rs.getString(3));
            m.put("requested", rs.getInt(4));
            m.put("status", rs.getString(5));
            m.put("accepted", rs.getInt(6));
            m.put("rejected", rs.getInt(7));
            m.put("error", rs.getString(8));
            m.put("at", rs.getTimestamp(9).toInstant());
            return m;
        }).list());
        return out;
    }

    /** 특정 에이전트의 최근 50개 답변과 선택 이유(의도 · 의미군 · 후보 출처) */
    public Map<String, Object> recentReplies(UUID agentId) {
        if (!accounts.isAgent(agentId)) throw new ApiProblem(404, "NOT_FOUND", "에이전트가 아닙니다.");
        return Map.of("replies", db.sql("""
                SELECT u.used_at, p.nickname, u.intent, u.meaning_group, u.rendered_text, u.template_id IS NULL AS ai
                FROM agent_utterance_usage u LEFT JOIN players p ON p.id=u.counterpart_player_id
                WHERE u.agent_player_id=? ORDER BY u.used_at DESC, u.id DESC LIMIT 50
                """).param(agentId).query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("at", rs.getTimestamp(1).toInstant());
            m.put("to", rs.getString(2));
            m.put("intent", rs.getString(3));
            m.put("meaningGroup", rs.getString(4));
            m.put("text", rs.getString(5));
            m.put("source", rs.getString(5) == null ? "무응답" : rs.getBoolean(6) ? "AI 즉석" : "후보 DB");
            return m;
        }).list());
    }

    // ---------- 비동기 AI 후보 생성 · 보충 ----------

    public Map<String, Object> enqueue(UUID adminId, String intent, String style, int count, List<String> persona) {
        if (!INTENTS.contains(intent) || "UNKNOWN".equals(intent) || !STYLES.contains(style)) throw new ApiProblem(400, "INVALID_BATCH", "의도 · 말투가 올바르지 않습니다.");
        if (count < 1 || count > 50) throw new ApiProblem(400, "INVALID_BATCH", "1~50개입니다.");
        UUID id = db.sql("""
                INSERT INTO agent_utterance_generation_batches(intent,speech_style,requested_count,persona_constraints,created_by) VALUES (?,?,?,CAST(? AS jsonb),?)
                RETURNING id
                """).params(intent, style, count, json.writeValueAsString(persona == null ? List.of() : persona), adminId).query(UUID.class).single();
        return Map.of("id", id, "status", "queued");
    }

    /** 후보가 모자라면 보충 줄에 넣는다 (같은 의도 · 말투는 1시간에 한 번). 채팅 응답 경로에서 AI 를 부르지 않는다 */
    void requestRefill(String intent, String style) {
        if ("UNKNOWN".equals(intent)) return;
        boolean recent = db.sql("SELECT EXISTS(SELECT 1 FROM agent_utterance_generation_batches WHERE intent=? AND speech_style=? AND created_at > now() - interval '1 hour')")
                .params(intent, style).query(Boolean.class).single();
        if (!recent) db.sql("INSERT INTO agent_utterance_generation_batches(intent,speech_style,requested_count) VALUES (?,?,8)").params(intent, style).update();
    }

    /** 줄에서 하나 꺼내 생성 → 검사 → 저장 (80점 이상 자동 승인). AI 가 꺼져 있으면 실패로 남긴다 */
    @SuppressWarnings("unchecked")
    public Map<String, Object> processOne() {
        UUID id = db.sql("""
                UPDATE agent_utterance_generation_batches SET status='generating' WHERE id = (
                  SELECT id FROM agent_utterance_generation_batches WHERE status='queued' ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED)
                RETURNING id
                """).query(UUID.class).optional().orElse(null);
        if (id == null) return Map.of("processed", false);
        Map<String, Object> batch = db.sql("SELECT intent, speech_style, requested_count, persona_constraints::text FROM agent_utterance_generation_batches WHERE id=?")
                .param(id).query((rs, i) -> Map.<String, Object>of("intent", rs.getString(1), "style", rs.getString(2), "count", rs.getInt(3), "persona", rs.getString(4)))
                .single();
        if (!brain.available()) {
            db.sql("UPDATE agent_utterance_generation_batches SET status='failed', error='AI_OFFLINE', completed_at=now() WHERE id=?").param(id).update();
            return Map.of("processed", true, "status", "failed");
        }
        String intent = (String) batch.get("intent"), style = (String) batch.get("style");
        List<String> existing = db.sql("SELECT text FROM agent_utterance_templates WHERE intent=? AND speech_style=? LIMIT 40").params(intent, style)
                .query(String.class).list();
        String system = """
                서울섬 게임 공개 채팅의 짧은 대사 후보를 만든다. JSON 배열만 출력: [{"meaningGroup":"대문자_밑줄","contextTags":[],"text":"..."}]
                의도 %s · 말투 %s(casual=반말, polite=존댓말, terse=아주 짧은 반말, playful=장난스러운 반말). 한 문장, 40자 이하.
                게임에 있는 것만 말한다 (낚시 · 농사 · 미니게임 · 레이싱 · 집 · 차 · 옷 · 명소 구경). {activity} {place} {goal} 자리표시를 써도 된다.
                상담원 말투 · AI 같은 말 · 개인정보 · 운영 이야기 · 욕설 금지. 이미 있는 문장과 어미만 바꾼 문장 금지.
                """.formatted(intent, style);
        String user = "개수: " + batch.get("count") + "\n성격 꼬리표: " + batch.get("persona") + "\n이미 있는 문장:\n- " + String.join("\n- ", existing);
        db.sql("UPDATE agent_utterance_generation_batches SET model=? WHERE id=?").params("npc-relay", id).update();
        Optional<String> raw = gate.think(null, "utterance_gen", AgentAiGate.Priority.LOW, system, user, Duration.ZERO, () -> brain.think(system, user));
        if (raw.isEmpty()) {
            db.sql("UPDATE agent_utterance_generation_batches SET status='queued' WHERE id=?").param(id).update(); // 자리가 없었음: 나중에 다시
            return Map.of("processed", false, "status", "requeued");
        }
        db.sql("UPDATE agent_utterance_generation_batches SET status='validating' WHERE id=?").param(id).update();
        int accepted = 0, rejected = 0;
        try {
            String text = raw.get();
            int a = text.indexOf('['), b = text.lastIndexOf(']');
            List<Object> items = a < 0 || b <= a ? List.of() : json.readValue(text.substring(a, b + 1), List.class);
            for (Object o : items.stream().limit(50).toList()) {
                if (!(o instanceof Map<?, ?> m)) { rejected++; continue; }
                try {
                    Map<String, Object> r = create(new TemplateRequest(intent, String.valueOf(m.get("meaningGroup")), style, List.of(), "stranger",
                            m.get("contextTags") instanceof List<?> l ? (List<String>) l : List.of(), String.valueOf(m.get("text")), null), "ai", id, true);
                    if (Boolean.TRUE.equals(r.get("stored"))) accepted++;
                    else rejected++;
                } catch (ApiProblem e) {
                    rejected++;
                }
            }
            db.sql("UPDATE agent_utterance_generation_batches SET status='completed', accepted_count=?, rejected_count=?, completed_at=now() WHERE id=?")
                    .params(accepted, rejected, id).update();
        } catch (RuntimeException e) {
            db.sql("UPDATE agent_utterance_generation_batches SET status='failed', error=?, completed_at=now() WHERE id=?")
                    .params(AgentMind.clip("JSON 형식 오류: " + e.getMessage(), 500), id).update();
            return Map.of("processed", true, "status", "failed");
        }
        return Map.of("processed", true, "status", "completed", "accepted", accepted, "rejected", rejected);
    }

    /** 벡터가 없는 승인 후보에 벡터를 붙인다 (임베딩 서버가 꺼지면 다음에 다시) */
    public int embedMissing(int limit) {
        List<Map.Entry<UUID, String>> rows = db.sql("SELECT id, text FROM agent_utterance_templates WHERE embedding IS NULL AND enabled LIMIT ?").param(limit)
                .query((rs, i) -> Map.entry(rs.getObject(1, UUID.class), rs.getString(2))).list();
        int done = 0;
        for (Map.Entry<UUID, String> r : rows) {
            Optional<float[]> v = brain.embed(r.getValue());
            if (v.isEmpty()) break;
            db.sql("UPDATE agent_utterance_templates SET embedding=?, embedding_model=?, embedding_version=1, embedded_at=now() WHERE id=?")
                    .params(v.get(), brain.embedModel(), r.getKey()).update();
            done++;
        }
        return done;
    }

    private void requireAgent(UUID playerId) {
        if (!accounts.isAgent(playerId)) throw new ApiProblem(403, "NOT_AN_AGENT", "에이전트 계정만 쓸 수 있습니다.");
    }
}
