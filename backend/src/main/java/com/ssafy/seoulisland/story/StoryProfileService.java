package com.ssafy.seoulisland.story;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.npc.NpcPrivacy;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

/**
 * 고향 친구 개인화 프로필 (main-story-v2.md 5-2 · 0-8 F24): {@code player_profiles.story} jsonb 한 칸.
 *
 * <ul>
 *   <li>칸은 화이트리스트만 받는다. 선택지 칸은 선택지 코드나 플레이어가 직접 쓴 글을 그대로 둔다 (코드도 짧은 글이라 같은 길이 규칙).</li>
 *   <li>직접 쓴 글은 앞뒤 공백을 자르고 길이를 제한한다. 개인정보(전화 · 이메일 · 주소 · 비밀값 등, {@link NpcPrivacy})가
 *       보이면 <b>저장하지 않고 400 으로 거절</b>한다 (잘라 내서 저장하면 뜻이 바뀐 글이 남는다).</li>
 *   <li>LLM 출력은 저장하지 않는다. 여기로 오는 값은 모두 플레이어 입력 · 고정 선택지다.</li>
 *   <li>{@code reunionDone} 은 내부 칸이다. 재회 대화 API 만 켠다 (설정에서 고치거나 지울 수 없다).</li>
 * </ul>
 * 행이 없는 플레이어는 처음 저장할 때 행을 만든다 (upsert). 읽기만으로는 만들지 않는다.
 */
@Service
public class StoryProfileService {

    /** 글 칸 → 최대 글자 수 (코드 포인트) */
    static final Map<String, Integer> TEXT_FIELDS = textFields();
    static final Set<String> DREAM_MOODS = Set.of("GOOD", "STRUGGLING", "SEARCHING");
    static final Set<String> MBTI = Set.of(
            "ISTJ", "ISFJ", "INFJ", "INTJ", "ISTP", "ISFP", "INFP", "INTP",
            "ESTP", "ESFP", "ENFP", "ENTP", "ESTJ", "ESFJ", "ENFJ", "ENTJ");
    /** 재회 대화 어릴 적 추억 선택지 (main-story-v2-script.md 1-2). NONE = 말 안 할래 */
    static final Set<String> MEMORY_CHOICES = Set.of("CREEK_FISHING", "SOCCER_TILL_DUSK", "TTEOKBOKKI_STAMPS", "SECRET_BASE");
    static final String REUNION_DONE = "reunionDone";

    private static Map<String, Integer> textFields() {
        Map<String, Integer> m = new LinkedHashMap<>();
        m.put("nickname", 8);
        m.put("memory", 30);
        m.put("hobby", 20);
        m.put("rest", 20);
        m.put("food", 20);
        m.put("dream", 20);
        m.put("reason", 30);
        m.put("travel", 20);
        return Map.copyOf(m);
    }

    /** 설정 화면에서 고치고 지울 수 있는 칸 */
    static boolean editable(String field) {
        return TEXT_FIELDS.containsKey(field) || "dreamMood".equals(field) || "mbti".equals(field);
    }

    public record ReunionRequest(String nickname, String memoryChoice, String memoryText, Boolean skip) {}
    public record RemiRequest(String hobby, String rest) {}
    public record RealtorRequest(String reasonChoice, String reasonText) {}

    private static final Map<String, String> REASON_CHOICES = Map.of(
            "FRESH_START", "새 출발",
            "WORK", "일",
            "DREAM", "꿈",
            "FOLLOW_FRIEND", "친구 따라",
            "CURIOUS", "그냥 궁금해서",
            "NONE", "말 안 할래");

    private final JdbcClient db;
    private final ObjectMapper json;
    private final StoryProgressionService progression;

    public StoryProfileService(JdbcClient db, ObjectMapper json, StoryProgressionService progression) {
        this.db = db; this.json = json; this.progression = progression;
    }

    /** 저장된 칸 + reunionDone(기본 false). 행이 없으면 빈 프로필 */
    @Transactional(readOnly = true)
    public Map<String, Object> get(UUID playerId) {
        return view(read(playerId));
    }

    /** 부분 수정: 보낸 칸만 바꾼다. null · 빈 글은 그 칸을 지운다. 모르는 칸 · 잘못된 값이 하나라도 있으면 아무것도 저장하지 않는다 */
    @Transactional
    public Map<String, Object> update(UUID playerId, JsonNode body) {
        if (body == null || !body.isObject()) throw invalid(null, "프로필은 JSON 객체여야 해요.");
        ObjectNode set = json.createObjectNode();
        List<String> clear = new ArrayList<>();
        for (Map.Entry<String, JsonNode> e : body.properties()) {
            String field = e.getKey();
            if (!editable(field)) throw invalid(field, "고칠 수 없는 칸이에요.");
            JsonNode value = e.getValue();
            if (value == null || value.isNull() || value.isString() && value.asString().isBlank()) { clear.add(field); continue; }
            if (!value.isString()) throw invalid(field, "글로 보내 주세요.");
            set.put(field, clean(field, value.asString()));
        }
        write(playerId, set, clear);
        return get(playerId);
    }

    /** 설정 화면: 칸 하나 지우기 */
    @Transactional
    public Map<String, Object> delete(UUID playerId, String field) {
        if (!editable(field)) throw invalid(field, "지울 수 없는 칸이에요.");
        write(playerId, json.createObjectNode(), List.of(field));
        return get(playerId);
    }

    /**
     * 재회 대화 (REUNION_TALK, 고정 대사): 호칭 · 어릴 적 추억을 저장하고 재회를 끝낸다. 냥 보상은 없다.
     * 건너뛰기 = 호칭은 캐릭터 이름, 추억은 비움. 이미 재회를 마쳤으면 프로필은 그대로 두고(설정에서 고친다) 단계만 맞춘다 (멱등).
     * 1장 시작을 지난 옛 계정도 같은 경로로 reunionDone 만 켜고 단계는 바꾸지 않는다.
     */
    @Transactional
    public Map<String, Object> reunion(UUID playerId, ReunionRequest req) {
        progression.lockProgress(playerId);
        ObjectNode current = lockedRead(playerId);
        boolean skip = req != null && Boolean.TRUE.equals(req.skip());
        if (!current.path(REUNION_DONE).asBoolean(false)) {
            ObjectNode set = json.createObjectNode();
            String nickname = skip || req == null || blank(req.nickname()) ? characterName(playerId) : clean("nickname", req.nickname());
            if (nickname != null) set.put("nickname", nickname);
            if (!skip && req != null) {
                if (!blank(req.memoryText())) set.put("memory", clean("memory", req.memoryText()));
                else if (!blank(req.memoryChoice()) && !"NONE".equals(req.memoryChoice())) {
                    if (!MEMORY_CHOICES.contains(req.memoryChoice())) throw invalid("memoryChoice", "모르는 추억 선택지예요.");
                    set.put("memory", req.memoryChoice());
                }
            }
            set.put(REUNION_DONE, true);
            write(playerId, set, List.of());
        }
        progression.completedReunion(playerId, skip);
        return get(playerId);
    }

    @Transactional
    public Map<String, Object> remiConversation(UUID playerId, RemiRequest req) {
        if (req == null || blank(req.hobby()) || blank(req.rest())) throw invalid(null, "취미와 쉬는 방법을 모두 답해 주세요.");
        String hobby = clean("hobby", req.hobby());
        String rest = clean("rest", req.rest());
        if (progression.completedRemiConversation(playerId)) {
            ObjectNode set = json.createObjectNode();
            set.put("hobby", hobby);
            set.put("rest", rest);
            write(playerId, set, List.of());
        }
        return get(playerId);
    }

    /** 4장 몽실 상담: 고정 선택지 또는 직접 입력한 서울 온 이유를 저장하고 단계를 함께 끝낸다. */
    @Transactional
    public Map<String, Object> consultRealtor(UUID playerId, RealtorRequest req) {
        if (req == null) throw invalid("reason", "서울에 온 이유를 골라 주세요.");
        progression.lockProgress(playerId);
        String reason;
        if (!blank(req.reasonText())) {
            reason = clean("reason", req.reasonText());
        } else {
            reason = REASON_CHOICES.get(req.reasonChoice());
            if (reason == null) throw invalid("reasonChoice", "모르는 선택지예요.");
        }
        ObjectNode set = json.createObjectNode();
        set.put("reason", reason);
        set.put("realtorConsulted", true);
        write(playerId, set, List.of());
        progression.completedRealtorConsultation(playerId, reason);
        return get(playerId);
    }

    // --- 검사 ----------------------------------------------------------------

    /** 앞뒤 공백 자르기 · 줄바꿈 접기 · 길이 · 개인정보 검사. 선택 칸(dreamMood · mbti)은 코드만 */
    String clean(String field, String raw) {
        String text = raw.strip().replaceAll("\\s+", " ");
        if ("dreamMood".equals(field)) {
            if (!DREAM_MOODS.contains(text)) throw invalid(field, "요즘 상태는 GOOD · STRUGGLING · SEARCHING 중 하나예요.");
            return text;
        }
        if ("mbti".equals(field)) {
            String upper = text.toUpperCase(java.util.Locale.ROOT);
            if (!MBTI.contains(upper)) throw invalid(field, "MBTI 16유형 중 하나를 골라 주세요.");
            return upper;
        }
        int max = TEXT_FIELDS.get(field);
        if (text.isEmpty()) throw invalid(field, "빈 칸은 저장할 수 없어요.");
        if (text.codePointCount(0, text.length()) > max) throw invalid(field, "%d자까지만 쓸 수 있어요.".formatted(max));
        if (text.chars().anyMatch(Character::isISOControl)) throw invalid(field, "쓸 수 없는 글자가 있어요.");
        if (!NpcPrivacy.found(text).isEmpty()) {
            throw invalid(field, "전화번호 · 주소 같은 개인정보는 저장하지 않아요. 다른 말로 적어 주세요.");
        }
        return text;
    }

    private static boolean blank(String s) { return s == null || s.isBlank(); }

    private static ApiV1Exception invalid(String field, String message) {
        return field == null ? ApiV1Exception.of(ErrorCode.INVALID_REQUEST, message)
                : ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST, message, "field", field);
    }

    // --- 저장 ----------------------------------------------------------------

    private ObjectNode read(UUID playerId) {
        return parse(db.sql("SELECT story::text FROM player_profiles WHERE player_id=?").param(playerId).query(String.class).optional().orElse(null));
    }

    /** 재회를 두 번 동시에 보내도 한 번만 저장되게 플레이어 행을 잠근다 */
    private ObjectNode lockedRead(UUID playerId) {
        db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(playerId).query(UUID.class).optional()
                .orElseThrow(ApiV1Exception::notFound);
        return read(playerId);
    }

    private ObjectNode parse(String raw) {
        if (raw == null || raw.isBlank()) return json.createObjectNode();
        JsonNode node = json.readTree(raw);
        return node instanceof ObjectNode object ? object : json.createObjectNode();
    }

    /** 칸 단위 병합 · 삭제를 SQL 한 번으로 (다른 저장(look · settings …)과 겹쳐도 서로 덮지 않는다) */
    private void write(UUID playerId, ObjectNode set, List<String> clear) {
        if (set.isEmpty() && clear.isEmpty()) return;
        String patch = json.writeValueAsString(set);
        String removed = "{" + String.join(",", clear) + "}"; // 화이트리스트 칸 이름만 들어온다
        db.sql("""
                INSERT INTO player_profiles(player_id,story) VALUES (?,CAST(? AS jsonb))
                ON CONFLICT (player_id) DO UPDATE
                   SET story=(player_profiles.story || CAST(? AS jsonb)) - CAST(? AS text[]),updated_at=now()
                """).params(playerId, patch, patch, removed).update();
    }

    private String characterName(UUID playerId) {
        return db.sql("SELECT nickname FROM players WHERE id=?").param(playerId).query(String.class).optional().orElse(null);
    }

    private Map<String, Object> view(ObjectNode story) {
        Map<String, Object> out = new LinkedHashMap<>();
        for (String field : List.of("nickname", "memory", "hobby", "rest", "food", "dream", "dreamMood", "reason", "mbti", "travel")) {
            JsonNode value = story.get(field);
            if (value != null && value.isString() && !value.asString().isBlank()) out.put(field, value.asString());
        }
        out.put(REUNION_DONE, story.path(REUNION_DONE).asBoolean(false));
        return out;
    }
}
