package com.ssafy.seoulisland.agent;

import java.util.Arrays;
import java.util.Collection;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.mvp.ApiProblem;

import tools.jackson.databind.json.JsonMapper;

/** DB 카드와 기존 설정 목록을 함께 보는 AI 에이전트 계정 저장소. */
@Component
public class AgentAccounts {

    public record AgentChange(UUID playerId, UUID accountId, String loginId, String nickname) {
    }

    private static final Pattern NICKNAME = Pattern.compile("^[^\\p{Cc}\\p{Cf}]{1,8}$");
    private final JdbcClient db;
    private final JsonMapper json;
    private final List<String> configuredLoginIds;
    private final Map<UUID, Boolean> positiveCache = new ConcurrentHashMap<>();

    public AgentAccounts(JdbcClient db, JsonMapper json,
            @Value("${app.agents.login-ids:daesan01,wakachika,wakanda4ever}") String loginIds) {
        this.db = db;
        this.json = json;
        this.configuredLoginIds = Arrays.stream(loginIds.split(",")).map(String::trim).filter(s -> !s.isEmpty()).toList();
    }

    /** false 는 저장하지 않는다. 관리자가 카드를 추가하면 재시작 없이 바로 에이전트가 될 수 있어야 한다. */
    public boolean isAgent(UUID playerId) {
        if (playerId == null) return false;
        if (Boolean.TRUE.equals(positiveCache.get(playerId))) return true;
        boolean found = db.sql("""
                SELECT EXISTS(
                  SELECT 1 FROM players p JOIN accounts a ON a.id=p.account_id
                  JOIN auth_identities ai ON ai.account_id=p.account_id
                  WHERE p.id=:id AND a.status='ACTIVE' AND ai.provider='LOCAL' AND (
                    ai.provider_subject IN (:ids) OR EXISTS(
                      SELECT 1 FROM agent_cards c WHERE c.login_id=ai.provider_subject AND c.enabled
                    )
                  )
                )
                """).param("id", playerId).param("ids", safeConfiguredIds()).query(Boolean.class).single();
        if (found) positiveCache.put(playerId, true);
        return found;
    }

    /**
     * 관리자 [접속 중] 구분용: 주어진 플레이어 중 에이전트 계정인 것. 꺼 둔 카드도 사람은 아니므로 에이전트로 센다
     * (권한 판단 {@link #isAgent} 는 켜진 카드만 본다). 한 번의 쿼리로 묻는다.
     */
    public Set<UUID> agentIdsAmong(Collection<UUID> playerIds) {
        if (playerIds == null || playerIds.isEmpty()) return Set.of();
        return new HashSet<>(db.sql("""
                SELECT p.id FROM players p JOIN accounts a ON a.id=p.account_id
                JOIN auth_identities ai ON ai.account_id=p.account_id
                WHERE p.id IN (:pids) AND a.status='ACTIVE' AND ai.provider='LOCAL' AND (
                  ai.provider_subject IN (:ids) OR EXISTS(SELECT 1 FROM agent_cards c WHERE c.login_id=ai.provider_subject)
                )
                """).param("pids", List.copyOf(playerIds)).param("ids", safeConfiguredIds()).query(UUID.class).list());
    }

    /** 실행기가 모든 에이전트에게 실제 면허 원장과 게임 플레이 기록을 만들기 위한 체크리스트. */
    public Map<String, Object> requiredActivities(UUID playerId) {
        requireAgent(playerId);
        boolean drivingLicense = db.sql("SELECT EXISTS(SELECT 1 FROM player_driving_licenses WHERE player_id=?)")
                .param(playerId).query(Boolean.class).single();
        boolean gamePlayed = db.sql("""
                SELECT EXISTS(
                  SELECT 1 FROM minigame_runs WHERE player_id=? AND status IN ('ACCEPTED','LEGACY')
                  UNION ALL
                  SELECT 1 FROM player_game_xp WHERE player_id=? AND plays > 0
                )
                """).params(playerId, playerId).query(Boolean.class).single();
        return Map.of("drivingLicense", drivingLicense, "gamePlayed", gamePlayed,
                "complete", drivingLicense && gamePlayed);
    }

    /** 에이전트 플레이어 (관리자 화면용). 아직 실행기가 가입하지 않은 카드는 제외된다. */
    public List<Map<String, Object>> players() {
        return db.sql("""
                SELECT p.id,p.nickname,p.coin_balance FROM players p
                JOIN accounts a ON a.id=p.account_id
                JOIN auth_identities ai ON ai.account_id=p.account_id
                WHERE a.status='ACTIVE' AND ai.provider='LOCAL' AND (
                  ai.provider_subject IN (:ids) OR EXISTS(
                    SELECT 1 FROM agent_cards c WHERE c.login_id=ai.provider_subject AND c.enabled
                  )
                ) ORDER BY p.nickname
                """).param("ids", safeConfiguredIds()).query((rs, i) -> Map.<String, Object>of(
                "playerId", rs.getObject("id", UUID.class),
                "nickname", rs.getString("nickname"),
                "coins", rs.getLong("coin_balance"))).list();
    }

    /** 관리자 에이전트 목록의 빠른 이름 변경. 플레이어 이름과 실행기 카드 이름을 한 트랜잭션에서 맞춘다. */
    @Transactional
    public AgentChange rename(UUID playerId, String value) {
        AgentChange agent = editable(playerId);
        String nickname = value == null ? "" : value.strip();
        if (!NICKNAME.matcher(nickname).matches()) throw new ApiProblem(400, "INVALID_NICKNAME", "닉네임은 1~8글자입니다.");
        List<String> existing = db.sql("""
                SELECT nickname FROM players WHERE nickname IS NOT NULL AND id<>?
                UNION SELECT nickname FROM agent_cards WHERE login_id<>?
                """).params(playerId, agent.loginId()).query(String.class).list();
        AgentNicknames.Rejection rejection = AgentNicknames.rejection(nickname, existing);
        if (rejection != null) throw new ApiProblem(rejection.status(), rejection.code(), rejection.message());
        try {
            db.sql("UPDATE players SET nickname=? WHERE id=?").params(nickname, playerId).update();
            db.sql("UPDATE agent_cards SET nickname=?,card=jsonb_set(card,'{nickname}',to_jsonb(CAST(? AS text)),true) WHERE login_id=?")
                    .params(nickname, nickname, agent.loginId()).update();
        } catch (DataIntegrityViolationException e) {
            throw new ApiProblem(409, "ALREADY_EXISTS", "이미 쓰고 있는 닉네임입니다.");
        }
        return new AgentChange(playerId, agent.accountId(), agent.loginId(), nickname);
    }

    /** 기록과 외래키는 남기고 카드와 계정을 비활성화하는 관리자 소프트 삭제. */
    @Transactional
    public AgentChange retire(UUID playerId) {
        AgentChange agent = editable(playerId);
        db.sql("UPDATE agent_cards SET enabled=false WHERE login_id=?").param(agent.loginId()).update();
        db.sql("UPDATE accounts SET status='DELETED',updated_at=now() WHERE id=?").param(agent.accountId()).update();
        db.sql("""
                INSERT INTO agent_runtime_controls(player_id,settings,updated_at) VALUES (?,jsonb_build_object('enabled',false),now())
                ON CONFLICT (player_id) DO UPDATE SET settings=agent_runtime_controls.settings || EXCLUDED.settings,updated_at=now()
                """).param(playerId).update();
        positiveCache.remove(playerId);
        return agent;
    }

    private AgentChange editable(UUID playerId) {
        return db.sql("""
                SELECT p.id,p.account_id,ai.provider_subject,p.nickname
                FROM players p JOIN accounts a ON a.id=p.account_id AND a.status='ACTIVE'
                JOIN auth_identities ai ON ai.account_id=p.account_id AND ai.provider='LOCAL'
                JOIN agent_cards c ON c.login_id=ai.provider_subject
                WHERE p.id=? AND c.enabled
                """).param(playerId).query((rs, i) -> new AgentChange(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class),
                        rs.getString(3), rs.getString(4))).optional()
                .orElseThrow(() -> new ApiProblem(404, "AGENT_NOT_FOUND", "관리할 수 있는 에이전트를 찾지 못했습니다."));
    }

    /** 실행기가 읽을 활성 카드. 비밀번호나 세션 정보는 들어 있지 않다. */
    public List<Map<String, Object>> cards(UUID requester) {
        requireAgent(requester);
        return db.sql("SELECT card::text FROM agent_cards WHERE enabled ORDER BY created_at,login_id")
                .query(String.class).list().stream().map(this::readCard).toList();
    }

    /** 관리자 화면의 간단한 선택값으로 완전한 실행기 카드를 만든다. */
    public Map<String, Object> createCard(String nickname, String gender, String personality) {
        String nick = nickname == null ? "" : nickname.strip();
        if (!NICKNAME.matcher(nick).matches()) throw new ApiProblem(400, "INVALID_NICKNAME", "닉네임은 1~8글자입니다.");
        requireAllowedNickname(nick);
        if (!List.of("m", "f").contains(gender)) throw new ApiProblem(400, "INVALID_GENDER", "성별은 m 또는 f 입니다.");
        String type = personality == null ? "steady" : personality;
        Map<String, Object> preset = preset(type);
        String loginId = "agent" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        Map<String, Object> card = new LinkedHashMap<>();
        card.put("loginId", loginId);
        card.put("nickname", nick);
        card.put("gender", gender);
        card.putAll(preset);
        card.put("spot", Map.of("x", 0, "z", 0));
        card.put("look", "f".equals(gender)
                ? Map.of("skin", "#e8b48a", "hair", "#6b4226", "shirt", "#ff8fa3", "pants", "#ffffff")
                : Map.of("skin", "#f6cba6", "hair", "#3b2416", "shirt", "#7bc8f6", "pants", "#4a6fa5"));
        try {
            db.sql("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?, ?, CAST(? AS jsonb))")
                    .params(loginId, nick, json.writeValueAsString(card)).update();
        } catch (DataIntegrityViolationException e) {
            throw new ApiProblem(409, "ALREADY_EXISTS", "이미 쓰고 있는 닉네임입니다.");
        }
        return Map.of("loginId", loginId, "nickname", nick, "card", card);
    }

    /** 관리자 생성 화면(11단계) · 자동 생성기(12단계)의 전체 카드. 검사는 {@link AgentCardRules} */
    public Map<String, Object> createFullCard(Map<String, Object> input) {
        Map<String, Object> card = AgentCardRules.normalize(input);
        requireAllowedNickname(String.valueOf(card.get("nickname")));
        String loginId = "agent" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        Map<String, Object> full = new LinkedHashMap<>();
        full.put("loginId", loginId);
        full.putAll(card);
        try {
            db.sql("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?, ?, CAST(? AS jsonb))")
                    .params(loginId, card.get("nickname"), json.writeValueAsString(full)).update();
        } catch (DataIntegrityViolationException e) {
            throw new ApiProblem(409, "ALREADY_EXISTS", "이미 쓰고 있는 닉네임입니다.");
        }
        return Map.of("loginId", loginId, "nickname", card.get("nickname"), "card", full);
    }

    /** 욕설 · 관리자 사칭 · 같은/숫자만 다른/비슷한 닉네임은 저장 전에 막는다 ({@link AgentNicknames}) */
    private void requireAllowedNickname(String nickname) {
        requireAllowedNickname(nickname, null);
    }

    /** 카드 수정: 자기 지금 이름(except)과 비슷한 건 괜찮다 */
    void requireAllowedNickname(String nickname, String except) {
        List<String> existing = db.sql("SELECT nickname FROM players WHERE nickname IS NOT NULL UNION SELECT nickname FROM agent_cards")
                .query(String.class).list().stream().filter(n -> except == null || !n.equals(except)).toList();
        AgentNicknames.Rejection r = AgentNicknames.rejection(nickname, existing);
        if (r != null) throw new ApiProblem(r.status(), r.code(), r.message());
    }

    private Map<String, Object> preset(String type) {
        return switch (type) {
            case "lively" -> Map.of("summary", "활발한 수다쟁이", "talk", 80, "speech", "밝은 반말", "risk", 75, "saving", 25,
                    "stats", Map.of("life", 35, "story", 35, "minigame", 50, "social", 70, "explore", 55),
                    "likes", List.of("minigame", "chat"), "casino", "sometimes", "wish", "친구 많이 만들기");
            case "racer" -> Map.of("summary", "승부를 좋아하는 레이서", "talk", 35, "speech", "짧은 반말", "risk", 65, "saving", 45,
                    "stats", Map.of("life", 20, "story", 35, "minigame", 75, "social", 30, "explore", 60),
                    "likes", List.of("kart", "minigame"), "casino", "rarely", "wish", "레이싱 1등");
            case "steady" -> Map.of("summary", "차분한 생활인", "talk", 45, "speech", "부드러운 존댓말", "risk", 25, "saving", 75,
                    "stats", Map.of("life", 65, "story", 55, "minigame", 25, "social", 40, "explore", 45),
                    "likes", List.of("farming", "home"), "casino", "rarely", "wish", "포근한 집");
            default -> throw new ApiProblem(400, "INVALID_PERSONALITY", "성격은 lively · racer · steady 중 하나입니다.");
        };
    }

    /** 카드를 지운 뒤: 에이전트 권한 캐시에서 뺀다 */
    void forget(UUID playerId) {
        if (playerId != null) positiveCache.remove(playerId);
    }

    private void requireAgent(UUID playerId) {
        if (!isAgent(playerId)) throw new ApiProblem(403, "NOT_AN_AGENT", "에이전트 계정만 쓸 수 있습니다.");
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> readCard(String raw) {
        return json.readValue(raw, Map.class);
    }

    private List<String> safeConfiguredIds() {
        return configuredLoginIds.isEmpty() ? List.of("__no_configured_agent__") : configuredLoginIds;
    }
}
