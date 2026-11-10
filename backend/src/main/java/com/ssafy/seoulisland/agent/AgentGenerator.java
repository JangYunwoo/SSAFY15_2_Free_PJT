package com.ssafy.seoulisland.agent;

import java.time.Duration;
import java.util.ArrayList;
import java.util.HashSet;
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

import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.npc.NpcThinkBridge;

import tools.jackson.databind.json.JsonMapper;

/**
 * AI 에이전트 자동 생성기 (로드맵 12단계, docs/designs/agent-generator.md).
 *
 * <p>관리자가 "AI로 생성"을 누르면 초안만 만든다 — 계정은 만들지 않는다. 관리자가 검토 · 수정 · 승인하면
 * {@code POST /api/v1/admin/agents/full} 로 저장한다 (같은 {@link AgentCardRules} 검사).
 *
 * <ul>
 *   <li>단순 난수가 아니라 제약 있는 생성: 성향 다양성 · 기존 에이전트와 겹침 · 성격/소비/취향/목표 모순 · 허용 콘텐츠 · 이룰 수 있는 목표</li>
 *   <li>AI 를 쓸 수 없거나 AI 초안이 검사를 못 넘으면 같은 제약 · 분포의 규칙 생성기로 대신한다</li>
 *   <li>모드 (2026-11-07 터미널 2): all(AI 가능하면 AI, 아니면 규칙) · life 생활형 랜덤 · game 게임형 랜덤 · ai AI로 생성 ·
 *       profile 행동 프로필만 다시(값이 실제로 바뀌어야 성공, 바뀐 칸을 돌려준다). "일부만 다시" · "비슷한 에이전트"는 없앴다.</li>
 *   <li>검증 6단계: 스키마 → 있는 콘텐츠 · 목표 → 성격 · 경제 · 목표 모순 → 기존 에이전트와 중복 → 닉네임 → 관리자 저장 승인.
 *       초안마다 단계별 결과(validation)와 닉네임 후보 3~5개(nicknameCandidates)를 준다. 저장은 관리자가 고른 한 개만.</li>
 * </ul>
 */
@Service
public class AgentGenerator {

    /** 이룰 수 있는 장기 목표 (실제 콘텐츠와 목표 관리자 6단계가 아는 것) */
    static final List<String> WISHES = List.of("포근한 집", "2층 집", "아파트 장만", "내 차 갖기", "슈퍼카", "레이싱 1등", "친구 많이 만들기",
            "서울섬 맛집 도장깨기", "여유 자금 모으기", "메인스토리 끝까지");
    static final Pattern FEASIBLE = Pattern.compile(".*((?<!맛)집|아파트|차|슈퍼카|레이싱|1등|친구|맛집|도장|자금|저축|스토리|돈|벌|옷|꾸미|미니게임|카지노|도감).*");
    static final List<String> BANNED = List.of("운영자", "관리자", "admin", "gm", "운영", "시발", "씨발", "병신", "개새", "섹스", "삼성", "애플",
            "nike", "kakao", "카카오", "네이버", "김싸피");
    static final List<String> SPEECH = List.of("짧은 반말", "밝은 반말", "부드러운 존댓말", "차분한 존댓말", "편한 반말, ㅋㅋ 가끔", "존댓말, 이모티콘 (ㅎㅎ)");
    static final List<String> SUMMARY = List.of("느긋한 생활인", "승부욕 강한 게이머", "말 많은 분위기 메이커", "계산 빠른 저축가", "호기심 많은 산책러",
            "조용한 낚시꾼", "부지런한 농부", "새것 좋아하는 멋쟁이", "스토리 덕후", "가끔 오는 레이서");
    static final List<String> QUIRK = List.of("길치라 자주 돌아감", "물고기 이름을 다 외움", "비 오는 날을 좋아함", "가구를 자주 옮김",
            "이기면 말이 많아짐", "아침에만 부지런함", "새 옷을 사면 바로 입어 봄");

    private final JdbcClient db;
    private final AgentAccounts accounts;
    private final NpcThinkBridge brain;
    private final AgentAiGate gate;
    private final JsonMapper json;

    public AgentGenerator(JdbcClient db, AgentAccounts accounts, NpcThinkBridge brain, AgentAiGate gate, JsonMapper json) {
        this.db = db;
        this.accounts = accounts;
        this.brain = brain;
        this.gate = gate;
        this.json = json;
    }

    /** 지금 켜진 카드 중 외국어권 비율 (카드가 없거나 DB 를 못 읽으면 null) */
    Double foreignShare() {
        try {
            return db.sql("SELECT CASE WHEN count(*)=0 THEN NULL ELSE (count(*) FILTER (WHERE coalesce(card->>'locale','ko-KR') <> 'ko-KR'))::float / count(*) END FROM agent_cards WHERE enabled")
                    .query(Double.class).optional().orElse(null);
        } catch (RuntimeException e) {
            return null;
        }
    }

    public record GenerateRequest(String mode, Integer count, Map<String, Object> base, List<String> regenerate, Long seed, Boolean useAi) {
    }

    static final List<String> MODES = List.of("all", "life", "game", "ai", "profile");
    static final int NICKNAME_CANDIDATES = 4;

    // ---------- 생성 ----------

    public Map<String, Object> generate(UUID adminPlayerId, GenerateRequest req) {
        String mode = req == null || req.mode() == null ? "all" : req.mode();
        if (!MODES.contains(mode)) throw new ApiProblem(400, "INVALID_MODE", "all · life · game · ai · profile 중 하나입니다.");
        Random rng = new Random(req != null && req.seed() != null ? req.seed() : System.nanoTime());
        if ("profile".equals(mode)) return regenerateProfile(req, rng);
        int count = req == null || req.count() == null ? 1 : Math.max(1, Math.min(100, req.count()));
        List<Map<String, Object>> existing = existingCards();
        Set<String> takenNames = takenNicknames();
        List<String> existingNames = new ArrayList<>(existingNicknames());
        boolean wantAi = ("all".equals(mode) || "ai".equals(mode)) && (req == null || !Boolean.FALSE.equals(req.useAi()));
        String archetype = "life".equals(mode) || "game".equals(mode) ? mode : null;
        List<Map<String, Object>> drafts = new ArrayList<>();
        for (int i = 0; i < count; i++) {
            Map<String, Object> draft = null;
            String by = "rule";
            List<String> issues = new ArrayList<>();
            if (wantAi && count <= 5) {
                if (!brain.available()) issues.add("AI 를 쓸 수 없어 같은 기준의 규칙 생성기로 만들었습니다.");
                else {
                    Map<String, Object> fromAi = aiDraft(adminPlayerId, mode, req, existing);
                    if (fromAi == null) issues.add("AI 응답이 없거나 형식이 틀려 규칙 생성기로 만들었습니다.");
                    else {
                        List<String> problems = new ArrayList<>(check(fromAi, existing, takenNames));
                        String nickProblem = AgentNicknames.problem(String.valueOf(fromAi.get("nickname")), existingNames);
                        if (nickProblem != null) problems.add(nickProblem);
                        if (problems.isEmpty()) {
                            draft = fromAi;
                            by = "ai";
                        } else {
                            issues.add("AI 초안 거절: " + String.join(", ", problems));
                        }
                    }
                }
            }
            for (int attempt = 0; draft == null && attempt < 50; attempt++) {
                Map<String, Object> candidate = ruleDraft(rng, archetype);
                if (check(candidate, existing, takenNames).isEmpty()
                        && AgentNicknames.problem(String.valueOf(candidate.get("nickname")), existingNames) == null) draft = candidate;
            }
            if (draft == null) throw new ApiProblem(422, "GENERATION_FAILED", "제약을 만족하는 초안을 만들지 못했습니다.");
            Map<String, Object> card = AgentCardRules.normalize(draft);
            List<String> names = new ArrayList<>(List.of(String.valueOf(card.get("nickname"))));
            names.addAll(moreNicknames(card, existingNames, rng, NICKNAME_CANDIDATES - 1, names));
            takenNames.add(normalizeName((String) card.get("nickname")));
            existingNames.add((String) card.get("nickname"));
            existing.add(card);
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("card", card);
            out.put("by", by);
            out.put("archetype", archetype);
            out.put("reason", reason(card));
            out.put("expected", expected(card));
            out.put("issues", issues);
            out.put("nicknameCandidates", names);
            out.put("validation", validation(card, existing.subList(0, existing.size() - 1), existingNames.subList(0, existingNames.size() - 1)));
            drafts.add(out);
        }
        return Map.of("drafts", drafts, "saved", false);
    }

    /** 같은 정체성(언어권 · 닉네임 유형)으로 검사를 통과한 다른 이름 want 개 (숫자 꼬리 없음, 서로 · 기존과 겹치지 않음) */
    List<String> moreNicknames(Map<String, Object> card, List<String> existingNames, Random rng, int want, List<String> already) {
        List<String> taken = new ArrayList<>(existingNames);
        taken.addAll(already);
        List<String> out = new ArrayList<>();
        String style = String.valueOf(card.getOrDefault("nicknameStyle", "korean_game"));
        String locale = String.valueOf(card.getOrDefault("locale", "ko-KR"));
        for (int attempt = 0; out.size() < want && attempt < want * 60; attempt++) {
            String n = nicknameFor(style, locale, rng);
            if (n == null || AgentNicknames.digitTail(n) || AgentNicknames.problem(n, taken) != null) continue;
            out.add(n);
            taken.add(n);
        }
        return out;
    }

    /** 검증 단계별 결과: 스키마 · 콘텐츠 · 모순 · 중복 · 닉네임 · 관리자 승인(늘 대기 — 저장은 관리자가 누를 때만) */
    @SuppressWarnings("unchecked")
    List<Map<String, Object>> validation(Map<String, Object> card, List<Map<String, Object>> existing, List<String> existingNames) {
        List<String> problems = check(card, existing, Set.of());
        String nick = AgentNicknames.problem(String.valueOf(card.get("nickname")), existingNames);
        List<Map<String, Object>> steps = new ArrayList<>();
        steps.add(step("schema", "형식", List.of()));
        steps.add(step("content", "있는 콘텐츠 · 이룰 수 있는 목표", problems.stream().filter(x -> x.contains("목표")).toList()));
        steps.add(step("consistency", "성격 · 경제 · 목표 모순", problems.stream().filter(x -> x.contains("성향") || x.contains("좋아하는데")).toList()));
        steps.add(step("duplicate", "기존 에이전트와 중복", problems.stream().filter(x -> x.contains("기존 에이전트") || x.contains("비슷한 이름")).toList()));
        List<String> nickProblems = new ArrayList<>(problems.stream().filter(x -> x.contains("닉네임") || x.contains("금칙어")).toList());
        if (nick != null) nickProblems.add(nick);
        steps.add(step("nickname", "닉네임", nickProblems));
        Map<String, Object> approval = new LinkedHashMap<>();
        approval.put("step", "approval");
        approval.put("label", "관리자 저장 승인");
        approval.put("ok", null);
        approval.put("problems", List.of());
        steps.add(approval);
        return steps;
    }

    private static Map<String, Object> step(String key, String label, List<String> problems) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("step", key);
        m.put("label", label);
        m.put("ok", problems.isEmpty());
        m.put("problems", problems);
        return m;
    }

    /** 행동 프로필 필드 (화면 비교용 이름) */
    static final Map<String, String> PROFILE_FIELDS = Map.of("activeHours", "접속 시간대", "sessionMinutes", "세션 길이", "favorites", "자주 하는 활동",
            "rare", "거의 안 하는 활동", "switchEvery", "활동 전환", "chatPerHour", "채팅 빈도", "placeMix", "장소 선호");

    /**
     * 행동 프로필만 다시 (지금 카드 성향 그대로). 값이 실제로 바뀐 초안만 성공 — 20번 뽑아도 같으면 422 PROFILE_UNCHANGED.
     * 돌려주는 changes 는 바뀐 칸의 전 · 후.
     */
    @SuppressWarnings("unchecked")
    Map<String, Object> regenerateProfile(GenerateRequest req, Random rng) {
        if (req == null || req.base() == null || !(req.base().get("stats") instanceof Map<?, ?>))
            throw new ApiProblem(400, "BASE_REQUIRED", "성향이 있는 기준 카드가 필요합니다.");
        Map<String, Object> base = req.base();
        Map<String, Object> before = base.get("profile") instanceof Map<?, ?> m ? (Map<String, Object>) m : Map.of();
        for (int attempt = 0; attempt < 20; attempt++) {
            Map<String, Object> after = AgentProfile.draw(base, populationNow(), rng);
            List<Map<String, Object>> changes = profileChanges(before, after);
            if (changes.isEmpty()) continue;
            Map<String, Object> card = new LinkedHashMap<>(base);
            card.put("profile", after);
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("card", card);
            out.put("by", "rule");
            out.put("changes", changes);
            out.put("issues", List.of());
            return Map.of("drafts", List.of(out), "saved", false);
        }
        throw new ApiProblem(422, "PROFILE_UNCHANGED", "행동 프로필이 바뀌지 않았습니다. 성향을 조금 바꾸거나 다시 눌러 주세요.");
    }

    static List<Map<String, Object>> profileChanges(Map<String, Object> before, Map<String, Object> after) {
        List<Map<String, Object>> out = new ArrayList<>();
        java.util.Set<String> keys = new java.util.LinkedHashSet<>(after.keySet());
        keys.addAll(before.keySet());
        for (String k : keys) {
            Object a = before.get(k), b = after.get(k);
            if (java.util.Objects.equals(String.valueOf(a), String.valueOf(b))) continue;
            Map<String, Object> c = new LinkedHashMap<>();
            c.put("field", k);
            c.put("label", PROFILE_FIELDS.getOrDefault(k, k));
            c.put("before", a);
            c.put("after", b);
            out.add(c);
        }
        return out;
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> aiDraft(UUID adminId, String mode, GenerateRequest req, List<Map<String, Object>> existing) {
        String system = """
                서울섬 게임에 사는 사람 같은 에이전트 카드 하나를 JSON 하나로만 만든다. 설명 없이 JSON만.
                칸: nickname(1~8자, 실제 유명인 · 브랜드 · 운영자처럼 보이는 이름 금지), gender(m|f), summary(60자), speech(40자), talk, risk, saving(0~100),
                stats{life,story,minigame,social,explore}(0~100, 서로 다르게), likes[], dislikes[] (허용: %s), casino(never|rarely|sometimes|often),
                wish(이룰 수 있는 목표: %s 중 하나와 비슷하게), firstGoal(40자), spending[] (허용: %s), quirk(약점 · 의외의 취향 한 줄).
                성격 · 소비 · 취향 · 목표가 서로 모순되지 않게. 감정을 과장하거나 AI 같은 말투를 넣지 않는다.
                """.formatted(String.join(",", AgentCardRules.CONTENT), String.join(",", WISHES), String.join(",", AgentCardRules.SPENDING));
        String user = "모드: " + mode + "\n닉네임: 자연스러운 한국어 게임 닉네임 또는 그 언어권 이름, 숫자 꼬리 · 번역투 · 과한 감성 낱말 금지"
                + "\n이미 있는 에이전트(겹치지 않게): " + existing.stream().limit(12).map(c -> c.get("nickname") + "/" + c.get("wish")).toList();
        Optional<String> raw = gate.think(adminId, "generate", AgentAiGate.Priority.NORMAL, system, user, Duration.ZERO, () -> brain.think(system, user));
        if (raw.isEmpty()) return null;
        try {
            String text = raw.get();
            int a = text.indexOf('{'), b = text.lastIndexOf('}');
            if (a < 0 || b <= a) return null;
            return json.readValue(text.substring(a, b + 1), Map.class);
        } catch (RuntimeException e) {
            return null;
        }
    }

    Map<String, Object> ruleDraft(Random rng) {
        return ruleDraft(rng, null);
    }

    /**
     * 규칙 생성기: 성향은 서로 다르게(한두 개 높고 한두 개 낮게), 취향 · 목표 · 소비 · 카지노를 성향에 맞춰 고른다.
     * archetype life = 생활 성향이 가장 높고 게임이 낮은 쪽(낚시 · 농사 · 집), game = 게임 성향이 가장 높고 생활이 낮은 쪽(미니게임 · 레이싱 · 차).
     */
    Map<String, Object> ruleDraft(Random rng, String archetype) {
        List<String> keys = new ArrayList<>(AgentCardRules.STATS);
        java.util.Collections.shuffle(keys, rng);
        if ("life".equals(archetype)) arrange(keys, "life", "minigame", rng);
        if ("game".equals(archetype)) arrange(keys, "minigame", "life", rng);
        Map<String, Object> stats = new LinkedHashMap<>();
        int[] pattern = { 70 + rng.nextInt(26), 50 + rng.nextInt(20), 35 + rng.nextInt(20), 20 + rng.nextInt(20), 5 + rng.nextInt(25) };
        for (int i = 0; i < keys.size(); i++) stats.put(keys.get(i), pattern[i]);
        String top = keys.get(0);
        Map<String, Object> card = new LinkedHashMap<>();
        Map<String, Object> identity = AgentIdentity.draw(rng, AgentIdentity.foreignChance(foreignShare())); // 언어권 (외국인 목표 30%) · 닉네임 유형 · 한국어 수준 · 시간대
        card.put("nickname", nicknameFor((String) identity.get("nicknameStyle"), (String) identity.get("locale"), rng));
        card.putAll(identity);
        card.put("gender", rng.nextBoolean() ? "m" : "f");
        card.put("stats", stats);
        int saving = 15 + rng.nextInt(80), risk = 10 + rng.nextInt(85);
        card.put("saving", saving);
        card.put("risk", risk);
        card.put("talk", "social".equals(top) ? 70 + rng.nextInt(26) : 20 + rng.nextInt(55));
        List<String> likes = new ArrayList<>(switch (top) {
            case "life" -> List.of("fishing", "farming");
            case "minigame" -> List.of("minigame", "kart");
            case "social" -> List.of("chat", "explore");
            case "explore" -> List.of("explore", "fishing");
            default -> List.of("story", "explore");
        });
        if (rng.nextBoolean()) likes.add("home");
        card.put("likes", likes.stream().distinct().limit(3).toList());
        String casino = saving >= 75 || risk <= 25 ? (rng.nextBoolean() ? "never" : "rarely") : risk >= 70 ? (rng.nextBoolean() ? "sometimes" : "often") : "rarely";
        card.put("casino", casino);
        List<String> dislikes = new ArrayList<>();
        if ("never".equals(casino)) dislikes.add("casino");
        if (!"life".equals(top) && rng.nextInt(3) == 0) dislikes.add("farming");
        dislikes.removeAll(likes);
        card.put("dislikes", dislikes);
        String wish = switch (top) {
            case "life" -> saving >= 60 ? (rng.nextBoolean() ? "아파트 장만" : "포근한 집") : "2층 집";
            case "minigame" -> rng.nextBoolean() ? "레이싱 1등" : (risk >= 60 ? "슈퍼카" : "내 차 갖기");
            case "social" -> "친구 많이 만들기";
            case "explore" -> "서울섬 맛집 도장깨기";
            default -> "메인스토리 끝까지";
        };
        // 2026-11-07: 목표 종류 1~3개를 섞어 뽑고, 꿈 문장 · 취향 · 카지노를 그에 맞춘다
        // 부딪히는 목표(저축형 + 도박 중독 · 카지노 안 함 + 도박 중독)는 지우지 않고 다른 목표로 다시 뽑는다 → 늘 1~3개
        List<String> goalTypes = new ArrayList<>(AgentGoalTypes.resolve(AgentGoalTypes.draw(rng), saving, casino, 70, rng));
        card.put("goalTypes", goalTypes);
        wish = AgentGoalTypes.of(goalTypes.get(0)).wish();
        List<String> goalLikes = new ArrayList<>((List<String>) card.get("likes"));
        for (String g : goalTypes) goalLikes.addAll(AgentGoalTypes.of(g).likes());
        if (goalTypes.contains("GAMBLER")) {
            card.put("casino", rng.nextBoolean() ? "sometimes" : "often");
            card.put("risk", Math.max(risk, 55));
            dislikes.remove("casino");
            card.put("dislikes", dislikes);
        } else goalLikes.remove("casino");
        goalLikes.removeAll(dislikes);
        card.put("likes", goalLikes.stream().distinct().limit(5).toList());
        card.put("wish", wish);
        card.put("firstGoal", wish.contains("집") || wish.contains("아파트") ? "계약금 모으기" : wish.contains("차") ? "운전면허 따기" : "섬 구경하기");
        // 2026-11-07: 성격 · 말투 · 경제 성향도 정해진 종류에서 무작위로
        String personalityType = AgentOptions.personalityFor(top, rng);
        String speechType = AgentOptions.SPEECH.get(rng.nextInt(AgentOptions.SPEECH.size()));
        card.put("personalityType", personalityType);
        card.put("speechType", speechType);
        card.put("economyType", AgentOptions.economyOf(((Number) card.get("saving")).intValue(), ((Number) card.get("risk")).intValue()));
        card.put("summary", AgentOptions.PERSONALITY_LABEL.get(personalityType));
        card.put("speech", AgentOptions.SPEECH_TEXT.get(speechType));
        card.put("spending", saving >= 70 ? List.of("savings", wish.contains("차") ? "car" : "home") : List.of("style", wish.contains("차") ? "car" : "furniture"));
        card.put("quirk", QUIRK.get(rng.nextInt(QUIRK.size())));
        card.put("profile", AgentProfile.draw(card, populationNow(), rng)); // 15단계: 사람 집단 분포에서 뽑은 행동 프로필
        return card;
    }

    /** top 을 맨 앞(가장 높은 성향), low 를 뒤 두 칸 중 하나(낮은 성향)로 옮긴다. 나머지 순서는 섞인 그대로 */
    static void arrange(List<String> keys, String top, String low, Random rng) {
        keys.remove(top);
        keys.add(0, top);
        keys.remove(low);
        keys.add(keys.size() - rng.nextInt(2), low);
    }

    /** 한국어 게임형은 낱말 조합 생성기(실제 유저 이름을 배우지 않음), 나머지 유형은 정체성 규칙 이름 */
    static String nicknameFor(String style, String locale, Random rng) {
        if ("korean_game".equals(style)) {
            for (int i = 0; i < 5; i++) {
                String n = AgentNicknames.draw(rng);
                if (n != null) return n;
            }
        }
        return AgentIdentity.nickname(style, locale, rng);
    }

    private AgentPopulation population;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void population(AgentPopulation population) {
        this.population = population;
    }

    private Map<String, Object> populationNow() {
        try {
            return population == null ? null : population.current();
        } catch (RuntimeException e) {
            return null; // 패턴이 없으면 무난한 기본값
        }
    }

    // ---------- 검사 ----------

    /** 초안 문제 목록 (비면 통과) */
    @SuppressWarnings("unchecked")
    List<String> check(Map<String, Object> draft, List<Map<String, Object>> existing, Set<String> takenNames) {
        List<String> problems = new ArrayList<>();
        Map<String, Object> card;
        try {
            card = AgentCardRules.normalize(draft);
        } catch (ApiProblem e) {
            problems.add(e.getMessage());
            return problems;
        }
        String nick = (String) card.get("nickname");
        if (takenNames.contains(normalizeName(nick))) problems.add("이미 있는 닉네임");
        if (AgentNicknames.digitTail(nick)) problems.add("닉네임 뒤 숫자 꼬리");
        String lower = nick.toLowerCase(Locale.ROOT);
        if (BANNED.stream().anyMatch(lower::contains) || AgentIdentity.banned(nick) != null) problems.add("금칙어 · 브랜드 · 운영자 이름");
        if (AgentIdentity.overused(nick, existing.stream().map(c -> String.valueOf(c.get("nickname"))).toList())) problems.add("비슷한 이름(같은 첫 글자 · 끝 글자)이 너무 많음");
        String wish = (String) card.get("wish");
        if (!FEASIBLE.matcher(wish).matches()) problems.add("이룰 수 없거나 게임에 없는 목표: " + wish);
        Map<String, Object> stats = (Map<String, Object>) card.get("stats");
        double[] v = AgentCardRules.STATS.stream().mapToDouble(k -> ((Number) stats.get(k)).doubleValue()).toArray();
        if (stddev(v) < 8) problems.add("성향이 모두 비슷함");
        List<String> likes = (List<String>) card.get("likes");
        if (likes.contains("minigame") && ((Number) stats.get("minigame")).intValue() < 20) problems.add("게임을 좋아하는데 게임 성향이 너무 낮음");
        if (likes.contains("farming") && ((Number) stats.get("life")).intValue() < 20) problems.add("농사를 좋아하는데 생활 성향이 너무 낮음");
        for (Map<String, Object> other : existing) {
            if (other.get("stats") instanceof Map<?, ?> os) {
                double dist = 0;
                for (String k : AgentCardRules.STATS) dist += Math.abs(((Number) stats.get(k)).doubleValue() - ((Number) ((Map<String, Object>) os).getOrDefault(k, 50)).doubleValue());
                if (dist < 25 && String.valueOf(other.get("wish")).equals(wish)) {
                    problems.add("기존 에이전트 " + other.get("nickname") + " 와 성향 · 목표가 거의 같음");
                    break;
                }
            }
        }
        return problems;
    }

    static double stddev(double[] v) {
        double mean = java.util.Arrays.stream(v).average().orElse(0);
        return Math.sqrt(java.util.Arrays.stream(v).map(x -> (x - mean) * (x - mean)).average().orElse(0));
    }

    /** 대소문자 · 공백 · 비슷한 문자를 무시한 닉네임 비교 키 */
    static String normalizeName(String s) {
        return AgentIdentity.key(s);
    }

    @SuppressWarnings("unchecked")
    List<Map<String, Object>> existingCards() {
        List<Map<String, Object>> out = new ArrayList<>();
        for (String raw : db.sql("SELECT card::text FROM agent_cards WHERE enabled").query(String.class).list()) {
            try {
                out.add(json.readValue(raw, Map.class));
            } catch (RuntimeException ignored) {
                // 깨진 카드는 비교에서 뺀다
            }
        }
        return out;
    }

    List<String> existingNicknames() {
        return db.sql("SELECT nickname FROM players WHERE nickname IS NOT NULL UNION SELECT nickname FROM agent_cards").query(String.class).list();
    }

    Set<String> takenNicknames() {
        Set<String> out = new HashSet<>();
        db.sql("SELECT nickname FROM players UNION SELECT nickname FROM agent_cards").query(String.class).list()
                .forEach(n -> out.add(normalizeName(n)));
        return out;
    }

    @SuppressWarnings("unchecked")
    static String reason(Map<String, Object> card) {
        Map<String, Object> s = (Map<String, Object>) card.get("stats");
        String top = AgentCardRules.STATS.stream().max((a, b) -> Integer.compare(((Number) s.get(a)).intValue(), ((Number) s.get(b)).intValue())).orElse("life");
        String label = Map.of("life", "생활", "story", "스토리", "minigame", "게임", "social", "사교", "explore", "탐험").get(top);
        return label + " 성향이 가장 높아 '" + card.get("wish") + "' 을(를) 목표로 하고, 저축 " + card.get("saving") + " · 위험 " + card.get("risk")
                + " 에 맞춰 카지노는 " + card.get("casino") + (card.get("quirk") != null ? ", 약점: " + card.get("quirk") : "");
    }

    @SuppressWarnings("unchecked")
    static Map<String, Object> expected(Map<String, Object> card) {
        Map<String, Object> s = (Map<String, Object>) card.get("stats");
        Map<String, Double> w = new LinkedHashMap<>();
        w.put("낚시 · 농사", ((Number) s.get("life")).doubleValue());
        w.put("미니게임", ((Number) s.get("minigame")).doubleValue());
        w.put("같이 놀기 · 대화", ((Number) s.get("social")).doubleValue());
        w.put("구경", ((Number) s.get("explore")).doubleValue());
        w.put("스토리", ((Number) s.get("story")).doubleValue());
        double total = w.values().stream().mapToDouble(Double::doubleValue).sum();
        Map<String, Object> out = new LinkedHashMap<>();
        w.forEach((k, v) -> out.put(k, total == 0 ? 0 : Math.round(v / total * 100)));
        return out;
    }

    // ---------- 생성 뒤 행동 분포가 설정과 맞는지 (평가기 연결) ----------

    /** 성향 비율과 최근 7일 행동 비율의 일치도 (1 − 총변동거리). 1 이면 완전히 같음 */
    @SuppressWarnings("unchecked")
    public Map<String, Object> alignment(UUID playerId) {
        if (!accounts.isAgent(playerId)) throw new ApiProblem(404, "NOT_FOUND", "에이전트가 아닙니다.");
        String raw = db.sql("""
                SELECT c.card::text FROM agent_cards c JOIN auth_identities ai ON ai.provider_subject=c.login_id AND ai.provider='LOCAL'
                JOIN players p ON p.account_id=ai.account_id WHERE p.id=? LIMIT 1
                """).param(playerId).query(String.class).optional().orElse(null);
        Map<String, Object> card = raw == null ? Map.of() : json.readValue(raw, Map.class);
        Map<String, Object> stats = card.get("stats") instanceof Map<?, ?> m ? (Map<String, Object>) m : Map.of();
        Map<String, Long> counts = new LinkedHashMap<>();
        db.sql("""
                SELECT CASE WHEN activity IN ('fishing','farming','sell') THEN 'life' WHEN activity IN ('minigame','casino') THEN 'minigame'
                            WHEN activity IN ('together','chat') THEN 'social' WHEN activity IN ('explore','place') THEN 'explore'
                            WHEN activity IN ('story','story_obj') THEN 'story' ELSE NULL END AS k, count(*)
                FROM agent_action_runs WHERE player_id=? AND status='DONE' AND selected_at >= now() - interval '7 days' GROUP BY 1
                """).param(playerId).query((rs, i) -> { if (rs.getString(1) != null) counts.put(rs.getString(1), rs.getLong(2)); return 1; }).list();
        return Map.of("score", score(stats, counts), "stats", stats, "actions", counts);
    }

    static double score(Map<String, Object> stats, Map<String, Long> counts) {
        double statTotal = AgentCardRules.STATS.stream().mapToDouble(k -> stats.get(k) instanceof Number n ? n.doubleValue() : 50).sum();
        double actTotal = counts.values().stream().mapToLong(Long::longValue).sum();
        if (statTotal == 0 || actTotal == 0) return 0;
        double tvd = 0;
        for (String k : AgentCardRules.STATS) {
            double p = (stats.get(k) instanceof Number n ? n.doubleValue() : 50) / statTotal;
            double q = counts.getOrDefault(k, 0L) / actTotal;
            tvd += Math.abs(p - q);
        }
        return AgentEvaluation.round(1 - tvd / 2);
    }
}
