package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import com.ssafy.seoulisland.npc.NpcThinkBridge;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

/** AI 에이전트 자동 생성기 (로드맵 12단계): 초안만 · 검사 · AI 실패 시 규칙 생성기 · 일부/비슷하게 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "app.agents.login-ids=agenttesta,agenttestb")
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AgentGeneratorApiTest {

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private JdbcTemplate jdbc;

    @MockitoBean
    private NpcThinkBridge brain;

    private ApiClient api;

    private ApiClient api() {
        if (api == null) api = new ApiClient(port);
        return api;
    }

    private Map<String, String> admin() {
        String admin = api().newSession();
        UUID id = UUID.fromString((String) api().send("GET", "/api/v1/me", null, admin).child("player").get("id"));
        jdbc.update("UPDATE accounts SET role = 'ADMIN' WHERE id = (SELECT account_id FROM players WHERE id = ?)", id);
        Res csrf = api().send("GET", "/api/v1/auth/csrf", null, admin);
        return Map.of("Cookie", admin, (String) csrf.body().get("headerName"), (String) csrf.body().get("token"));
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> drafts(Res r) {
        return (List<Map<String, Object>>) r.body().get("drafts");
    }

    @Test
    @DisplayName("초안만 만들고 저장하지 않는다 · AI 가 꺼져 있으면 규칙 생성기 · 초안은 모두 서버 카드 검사를 통과")
    void 규칙초안() {
        Map<String, String> admin = admin();
        long before = jdbc.queryForObject("SELECT count(*) FROM agent_cards", Long.class);
        when(brain.available()).thenReturn(false);
        Res r = api().sendWithHeaders("POST", "/api/v1/admin/agents/generate", Map.of("mode", "all", "count", 5, "seed", 7), admin);
        assertThat(r.status()).isEqualTo(200);
        assertThat(r.body()).containsEntry("saved", false);
        assertThat(drafts(r)).hasSize(5).allSatisfy(d -> {
            assertThat(d.get("by")).isEqualTo("rule");
            assertThat(d).containsKeys("reason", "expected", "card");
            @SuppressWarnings("unchecked")
            Map<String, Object> card = (Map<String, Object>) d.get("card");
            AgentCardRules.normalize(card);
        });
        assertThat(jdbc.queryForObject("SELECT count(*) FROM agent_cards", Long.class)).as("관리자 승인 전엔 저장 안 함").isEqualTo(before);
    }

    @Test
    @DisplayName("AI 초안이 검사를 통과하면 AI, 게임에 없는 콘텐츠를 내면 거절하고 규칙 생성기로 대신한다")
    void AI초안() {
        Map<String, String> admin = admin();
        when(brain.available()).thenReturn(true);
        when(brain.think(anyString(), anyString())).thenReturn(Optional.of("""
                {"nickname":"새벽낚시","gender":"m","summary":"조용한 새벽 낚시꾼","speech":"짧은 반말","talk":30,"risk":40,"saving":70,
                 "stats":{"life":80,"story":40,"minigame":20,"social":25,"explore":50},"likes":["fishing","home"],"dislikes":["casino"],
                 "casino":"never","wish":"포근한 집","firstGoal":"계약금 모으기","spending":["home","savings"],"quirk":"비 오는 날을 좋아함"}
                """));
        Res ok = api().sendWithHeaders("POST", "/api/v1/admin/agents/generate", Map.of("mode", "all"), admin);
        assertThat(drafts(ok).get(0)).containsEntry("by", "ai");
        when(brain.think(anyString(), anyString())).thenReturn(Optional.of("""
                {"nickname":"우주인","gender":"f","summary":"x","speech":"y","stats":{"life":10,"story":90,"minigame":20,"social":30,"explore":40},
                 "likes":["skydiving"],"casino":"never","wish":"우주여행"}
                """));
        Res fallback = api().sendWithHeaders("POST", "/api/v1/admin/agents/generate", Map.of("mode", "all"), admin);
        assertThat(drafts(fallback).get(0)).containsEntry("by", "rule");
        assertThat(drafts(fallback).get(0).get("issues").toString()).contains("AI 초안 거절");
    }

    @Test
    @DisplayName("행동 프로필 다시: 기준 카드가 필요하고, 값이 실제로 바뀌면 바뀐 칸 전 · 후를 준다 · 일부만/비슷한 생성은 없앴다")
    void 프로필_다시_생성() {
        Map<String, String> admin = admin();
        when(brain.available()).thenReturn(false);
        Map<String, Object> raw = new java.util.HashMap<>(AgentCardRulesTest.valid());
        raw.put("nickname", "기준카드");
        raw.put("stats", Map.of("life", 12, "story", 88, "minigame", 33, "social", 71, "explore", 19));
        raw.put("likes", List.of("chat", "story"));
        raw.put("wish", "메인스토리 끝까지");
        Map<String, Object> base = AgentCardRules.normalize(raw);
        assertThat(api().sendWithHeaders("POST", "/api/v1/admin/agents/generate", Map.of("mode", "profile"), admin).code()).isEqualTo("BASE_REQUIRED");
        assertThat(api().sendWithHeaders("POST", "/api/v1/admin/agents/generate", Map.of("mode", "similar", "base", base), admin).code()).isEqualTo("INVALID_MODE");
        assertThat(api().sendWithHeaders("POST", "/api/v1/admin/agents/generate", Map.of("mode", "partial", "base", base), admin).code()).isEqualTo("INVALID_MODE");
        Res profile = api().sendWithHeaders("POST", "/api/v1/admin/agents/generate", Map.of("mode", "profile", "base", base, "seed", 3), admin);
        assertThat(profile.status()).isEqualTo(200);
        Map<String, Object> d = drafts(profile).get(0);
        @SuppressWarnings("unchecked")
        Map<String, Object> card = (Map<String, Object>) d.get("card");
        assertThat(card.get("nickname")).isEqualTo("기준카드");
        assertThat(card.get("stats")).isEqualTo(base.get("stats"));
        assertThat((List<?>) d.get("changes")).isNotEmpty();
        assertThat(api().send("POST", "/api/v1/admin/agents/generate", Map.of("mode", "all"), api().newSession()).status()).isEqualTo(403);
    }

    @Test
    @DisplayName("생활형 · 게임형 랜덤과 AI 장애: 저장 없이 초안 · 닉네임 후보 3~5개(숫자 꼬리 없음) · 검증 단계 · 규칙 생성기 출처를 준다")
    void 생활형_게임형_AI장애() {
        Map<String, String> admin = admin();
        when(brain.available()).thenReturn(false);
        long cards = jdbc.queryForObject("SELECT count(*) FROM agent_cards", Long.class);
        for (String mode : List.of("life", "game", "ai")) {
            Res r = api().sendWithHeaders("POST", "/api/v1/admin/agents/generate", Map.of("mode", mode, "seed", 11), admin);
            assertThat(r.status()).as(mode).isEqualTo(200);
            Map<String, Object> d = drafts(r).get(0);
            assertThat(d.get("by")).isEqualTo("rule");
            List<?> names = (List<?>) d.get("nicknameCandidates");
            assertThat(names).hasSizeBetween(3, 5).doesNotHaveDuplicates();
            names.forEach(n -> assertThat(AgentNicknames.digitTail(String.valueOf(n))).as(String.valueOf(n)).isFalse());
            List<Object> steps = ((List<?>) d.get("validation")).stream().map(x -> ((Map<?, ?>) x).get("step")).map(Object.class::cast).toList();
            assertThat(steps).containsExactly("schema", "content", "consistency", "duplicate", "nickname", "approval");
            if ("ai".equals(mode)) assertThat(d.get("issues").toString()).contains("규칙 생성기");
        }
        assertThat(jdbc.queryForObject("SELECT count(*) FROM agent_cards", Long.class)).as("승인 전에는 카드가 생기지 않는다").isEqualTo(cards);
    }

    @Test
    @DisplayName("닉네임 후보: 관리자만, 저장하지 않고, 기존 유저 이름과 같거나 숫자만 다른 이름은 빠진다")
    @SuppressWarnings("unchecked")
    void 닉네임_후보() {
        Map<String, String> admin = admin();
        long before = jdbc.queryForObject("SELECT count(*) FROM agent_cards", Long.class);
        Res r = api().sendWithHeaders("GET", "/api/v1/admin/agents/nickname-candidates?count=6", null, admin);
        assertThat(r.status()).isEqualTo(200);
        List<String> c = (List<String>) r.body().get("candidates");
        assertThat(c).hasSize(6).doesNotHaveDuplicates();
        List<String> names = jdbc.queryForList("SELECT nickname FROM players UNION SELECT nickname FROM agent_cards", String.class);
        for (String n : c) assertThat(AgentNicknames.problem(n, names)).as(n).isNull();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM agent_cards", Long.class)).isEqualTo(before);
        assertThat(api().send("GET", "/api/v1/admin/agents/nickname-candidates", null, api().newSession()).status()).isEqualTo(403);
    }

    @Test
    @DisplayName("카드 저장: 욕설 · 관리자 사칭 · 숫자만 다른 · 한 글자만 다른 닉네임은 거절, 저장 안 됨")
    void 닉네임_저장_검사() {
        Map<String, String> admin = admin();
        Map<String, Object> card = new java.util.HashMap<>(AgentCardRulesTest.valid());
        card.put("nickname", "포근한판다");
        assertThat(api().sendWithHeaders("POST", "/api/v1/admin/agents/full", Map.of("card", card, "reason", "기준 카드"), admin).status())
                .isEqualTo(200);
        Map<String, String> expected = Map.of("운영자곰", "BANNED_NICKNAME", "씨발곰", "BANNED_NICKNAME", "포근한판다7", "SIMILAR_NICKNAME",
                "포근한판다", "ALREADY_EXISTS", "포근한팬다", "SIMILAR_NICKNAME");
        for (Map.Entry<String, String> e : expected.entrySet()) {
            card.put("nickname", e.getKey());
            Res res = api().sendWithHeaders("POST", "/api/v1/admin/agents/full", Map.of("card", card, "reason", "검사"), admin);
            assertThat(res.code()).as(e.getKey()).isEqualTo(e.getValue());
        }
        assertThat(jdbc.queryForObject("SELECT count(*) FROM agent_cards WHERE nickname IN ('운영자곰','씨발곰','포근한판다7','포근한팬다')",
                Long.class)).isZero();
    }
}
