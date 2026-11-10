package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;

import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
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

/** 교대 출근 (2026-11-07) */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "app.agents.login-ids=agenttesta,agenttestb")
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AgentRosterApiTest {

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

    private String agent(String nickname) {
        String loginId = "ut" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        jdbc.update("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?,?,CAST(? AS jsonb))", loginId, nickname, "{}");
        api().send("POST", "/api/v1/auth/signup", Map.of("loginId", loginId, "password", "testpassword1", "nickname", nickname), null);
        return api().send("POST", "/api/v1/auth/login", Map.of("loginId", loginId, "password", "testpassword1"), null).cookie();
    }

    private UUID player(String session) {
        return UUID.fromString((String) api().send("GET", "/api/v1/me", null, session).child("player").get("id"));
    }

    private static Map<String, Object> select(String messageId, String text, String speaker) {
        Map<String, Object> m = new HashMap<>();
        m.put("messageId", messageId);
        m.put("text", text);
        m.put("speaker", speaker);
        m.put("activity", "fishing");
        m.put("speechStyle", "casual");
        return m;
    }

    private Map<String, String> admin() {
        String admin = api().newSession();
        jdbc.update("UPDATE accounts SET role = 'ADMIN' WHERE id = (SELECT account_id FROM players WHERE id = ?)", player(admin));
        Res csrf = api().send("GET", "/api/v1/auth/csrf", null, admin);
        return Map.of("Cookie", admin, (String) csrf.body().get("headerName"), (String) csrf.body().get("token"));
    }

    @Test
    @DisplayName("에이전트는 자기 출근 여부를 읽고, 관리자가 모두 퇴근 · 모두 출근 · 교대 자동으로 바꾸면 바로 따른다")
    void 출퇴근() {
        String a = agent("교대하나");
        String loginId = jdbc.queryForObject("SELECT provider_subject FROM auth_identities WHERE provider='LOCAL' AND account_id=(SELECT account_id FROM players WHERE id=?)", String.class, player(a));
        Map<String, String> admin = admin();
        api().sendWithHeaders("PUT", "/api/v1/admin/agents/workforce", Map.of("mode", "all_in", "reason", "시험 시작"), admin);
        Res duty = api().send("GET", "/api/v1/agent/duty", null, a);
        assertThat(duty.status()).isEqualTo(200);
        assertThat(duty.body()).containsEntry("onDuty", true);
        Res out = api().sendWithHeaders("PUT", "/api/v1/admin/agents/workforce", Map.of("mode", "all_out", "reason", "주말 점검"), admin);
        assertThat(out.status()).isEqualTo(200);
        assertThat(out.body()).containsEntry("mode", "all_out").containsEntry("onDutyNow", 0);
        assertThat(api().send("GET", "/api/v1/agent/duty", null, a).body()).containsEntry("onDuty", false);
        // Value: protects=미가입 카드는 모두 퇴근이어도 가입 대상으로 보내고 등록 주민은 뺀다; fails_when=runnerLogins의 미가입 SQL이 빠지거나 all_out을 무시한다; why_new=기존 API 테스트는 가입된 현재 교대자만 검증한다; seam=none; no_claim=실행기의 실제 회원가입 요청은 검증하지 않음
        String pending = "pending" + UUID.randomUUID().toString().replace("-", "").substring(0, 10);
        jdbc.update("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?,?,CAST(? AS jsonb))", pending, "미가입카드", "{}");
        List<?> allOutLogins = (List<?>) api().send("GET", "/api/v1/agent/cards", null, a).body().get("activeLogins");
        assertThat(allOutLogins).anyMatch(pending::equals).noneMatch(loginId::equals);
        Res in = api().sendWithHeaders("PUT", "/api/v1/admin/agents/workforce", Map.of("mode", "auto", "targetOnline", 500, "shiftHours", 2, "reason", "다시 교대"), admin);
        assertThat(in.body()).containsEntry("mode", "auto").containsEntry("shiftHours", 2);
        assertThat(api().send("GET", "/api/v1/agent/duty", null, a).body()).containsEntry("onDuty", true);
        List<?> activeLogins = (List<?>) api().send("GET", "/api/v1/agent/cards", null, a).body().get("activeLogins");
        String bootstrap = jdbc.queryForObject("""
                SELECT c.login_id FROM agent_cards c
                LEFT JOIN auth_identities ai ON ai.provider='LOCAL' AND ai.provider_subject=c.login_id
                WHERE c.enabled AND ai.account_id IS NULL ORDER BY c.created_at,c.login_id LIMIT 1
                """, String.class);
        assertThat(activeLogins).first().isEqualTo(bootstrap);
        assertThat(activeLogins).anyMatch(pending::equals);
        assertThat(activeLogins).anyMatch(loginId::equals);
        assertThat(api().sendWithHeaders("PUT", "/api/v1/admin/agents/workforce", Map.of("targetOnline", 9999, "reason", "잘못"), admin).status()).isEqualTo(400);
        assertThat(api().send("GET", "/api/v1/agent/duty", null, api().newSession()).status()).isEqualTo(403);
        api().sendWithHeaders("PUT", "/api/v1/admin/agents/workforce", Map.of("mode", "auto", "targetOnline", 30, "shiftHours", 3, "reason", "기본값으로"), admin);
    }

    @Test
    @DisplayName("목록에서 고른 에이전트를 즉시 출근·퇴근시키고 자동 교대로 되돌린다")
    void 개별_출퇴근_API() {
        String a = agent("개별교대");
        UUID id = player(a);
        Map<String, String> admin = admin();
        api().sendWithHeaders("PUT", "/api/v1/admin/agents/workforce", Map.of("mode", "all_out", "reason", "개별 시험 준비"), admin);
        Res in = api().sendWithHeaders("POST", "/api/v1/admin/agents/duty", Map.of("playerIds", List.of(id), "onDuty", true, "reason", "지금 출근"), admin);
        assertThat(in.status()).isEqualTo(200);
        assertThat(in.body()).containsEntry("changed", 1).containsEntry("dutyMode", "in");
        assertThat(api().send("GET", "/api/v1/agent/duty", null, a).body())
                .containsEntry("onDuty", true).containsEntry("mode", "individual").containsEntry("forcedOnDuty", true);
        api().sendWithHeaders("POST", "/api/v1/admin/agents/duty", Map.of("playerIds", List.of(id), "onDuty", false, "reason", "지금 퇴근"), admin);
        assertThat(api().send("GET", "/api/v1/agent/duty", null, a).body()).containsEntry("onDuty", false).containsEntry("mode", "individual");
        Map<String, Object> autoBody = new HashMap<>();
        autoBody.put("playerIds", List.of(id)); autoBody.put("onDuty", null); autoBody.put("reason", "자동 복귀");
        api().sendWithHeaders("POST", "/api/v1/admin/agents/duty", autoBody, admin);
        assertThat(api().send("GET", "/api/v1/agent/duty", null, a).body()).containsEntry("onDuty", false).containsEntry("mode", "all_out");
        api().sendWithHeaders("PUT", "/api/v1/admin/agents/workforce", Map.of("mode", "auto", "targetOnline", 30, "reason", "기본값으로"), admin);
    }

    @Test
    @DisplayName("상세 개별 출근은 고른 한 명만 바꾸고 전체 설정 버전은 그대로, 실행기가 읽으면 반영됨 · 퇴근 · 자동 교대 복귀 · 재시작 뒤 유지")
    void 개별_출퇴근_한명만_상태() {
        String a = agent("한명출근");
        String b = agent("그대로둘");
        UUID ida = player(a);
        UUID idb = player(b);
        Map<String, String> admin = admin();
        api().sendWithHeaders("PUT", "/api/v1/admin/agents/workforce", Map.of("mode", "all_out", "reason", "개별 상태 시험 준비"), admin);
        api().send("GET", "/api/v1/agent/duty", null, a);
        api().send("GET", "/api/v1/agent/duty", null, b);
        long version = ((Number) api().sendWithHeaders("GET", "/api/v1/admin/agents/workforce", null, admin).body().get("version")).longValue();

        // 지금 출근: a 한 명만
        Res in = api().sendWithHeaders("POST", "/api/v1/admin/agents/duty", Map.of("playerIds", List.of(ida), "onDuty", true, "reason", "지금 출근"), admin);
        assertThat(in.status()).isEqualTo(200);
        assertThat(in.body()).containsEntry("changed", 1);
        assertThat(((Number) in.body().get("version")).longValue()).as("개별 조작은 전체 설정 버전을 올리지 않는다").isEqualTo(version);
        Res sa = api().sendWithHeaders("GET", "/api/v1/admin/agents/" + ida + "/duty", null, admin);
        assertThat(sa.status()).isEqualTo(200);
        assertThat(sa.body()).containsEntry("onDuty", true).containsEntry("mode", "individual").containsEntry("individual", "in")
                .containsEntry("online", false);
        assertThat(((Map<?, ?>) sa.body().get("runner")).get("state")).as("실행기가 아직 안 읽음").isEqualTo("waiting");
        assertThat(sa.body().get("changedAt")).isNotNull();
        Res sb = api().sendWithHeaders("GET", "/api/v1/admin/agents/" + idb + "/duty", null, admin);
        assertThat(sb.body()).containsEntry("onDuty", false).containsEntry("mode", "all_out").containsEntry("individual", "auto");
        assertThat(((Map<?, ?>) sb.body().get("runner")).get("state")).isEqualTo("applied");
        assertThat(api().send("GET", "/api/v1/agent/duty", null, b).body()).containsEntry("onDuty", false);

        // 실행기가 읽으면 반영됨
        assertThat(api().send("GET", "/api/v1/agent/duty", null, a).body()).containsEntry("onDuty", true);
        Map<?, ?> runner = (Map<?, ?>) api().sendWithHeaders("GET", "/api/v1/admin/agents/" + ida + "/duty", null, admin).body().get("runner");
        assertThat(runner.get("state")).isEqualTo("applied");
        assertThat(runner.get("onDuty")).isEqualTo(true);

        // 새로고침(서버 재시작) 뒤에도 개별 출근 유지
        AgentRoster restarted = new AgentRoster(db, jsonMapper);
        assertThat(restarted.dutyOf(ida).mode()).isEqualTo("individual");
        assertThat(restarted.dutyOf(ida).onDuty()).isTrue();
        assertThat(restarted.dutyOf(idb).onDuty()).isFalse();

        // 지금 퇴근: 반영 대기 → 실행기가 읽으면 반영됨
        api().sendWithHeaders("POST", "/api/v1/admin/agents/duty", Map.of("playerIds", List.of(ida), "onDuty", false, "reason", "지금 퇴근"), admin);
        Res out = api().sendWithHeaders("GET", "/api/v1/admin/agents/" + ida + "/duty", null, admin);
        assertThat(out.body()).containsEntry("onDuty", false).containsEntry("individual", "out");
        assertThat(((Map<?, ?>) out.body().get("runner")).get("state")).isEqualTo("waiting");
        api().send("GET", "/api/v1/agent/duty", null, a);
        assertThat(((Map<?, ?>) api().sendWithHeaders("GET", "/api/v1/admin/agents/" + ida + "/duty", null, admin).body().get("runner")).get("state"))
                .isEqualTo("applied");

        // 같은 출근 상태로 다시 요청(이미 퇴근인데 지금 퇴근)해도 실행기가 다음에 읽으면 반영됨
        api().sendWithHeaders("POST", "/api/v1/admin/agents/duty", Map.of("playerIds", List.of(ida), "onDuty", false, "reason", "다시 퇴근"), admin);
        assertThat(((Map<?, ?>) api().sendWithHeaders("GET", "/api/v1/admin/agents/" + ida + "/duty", null, admin).body().get("runner")).get("state"))
                .isEqualTo("waiting");
        api().send("GET", "/api/v1/agent/duty", null, a);
        assertThat(((Map<?, ?>) api().sendWithHeaders("GET", "/api/v1/admin/agents/" + ida + "/duty", null, admin).body().get("runner")).get("state"))
                .isEqualTo("applied");

        // 자동 교대 복귀: 개별 고정이 풀리고 전체 설정(모두 퇴근)을 따른다
        Map<String, Object> autoBody = new HashMap<>();
        autoBody.put("playerIds", List.of(ida)); autoBody.put("onDuty", null); autoBody.put("reason", "자동 교대 복귀");
        assertThat(api().sendWithHeaders("POST", "/api/v1/admin/agents/duty", autoBody, admin).body()).containsEntry("dutyMode", "auto");
        assertThat(api().sendWithHeaders("GET", "/api/v1/admin/agents/" + ida + "/duty", null, admin).body())
                .containsEntry("individual", "auto").containsEntry("mode", "all_out").containsEntry("onDuty", false);

        // 모두 출근(전체)은 그대로 두 명 다 출근, 개별 설정은 풀린다
        api().sendWithHeaders("POST", "/api/v1/admin/agents/duty", Map.of("playerIds", List.of(ida), "onDuty", false, "reason", "다시 개별 퇴근"), admin);
        Res all = api().sendWithHeaders("PUT", "/api/v1/admin/agents/workforce", Map.of("mode", "all_in", "reason", "모두 출근"), admin);
        assertThat(((Number) all.body().get("version")).longValue()).isGreaterThan(version);
        assertThat(api().sendWithHeaders("GET", "/api/v1/admin/agents/" + ida + "/duty", null, admin).body())
                .containsEntry("onDuty", true).containsEntry("mode", "all_in").containsEntry("individual", "auto");
        assertThat(api().send("GET", "/api/v1/agent/duty", null, b).body()).containsEntry("onDuty", true).containsEntry("mode", "all_in");

        // 에이전트가 아니면 404, 관리자가 아니면 거절
        assertThat(api().sendWithHeaders("GET", "/api/v1/admin/agents/" + UUID.randomUUID() + "/duty", null, admin).status()).isEqualTo(404);
        assertThat(api().send("GET", "/api/v1/admin/agents/" + ida + "/duty", null, a).status()).isIn(401, 403);
        api().sendWithHeaders("PUT", "/api/v1/admin/agents/workforce", Map.of("mode", "auto", "targetOnline", 30, "shiftHours", 3, "reason", "기본값으로"), admin);
    }

    @Autowired
    private org.springframework.jdbc.core.simple.JdbcClient db;

    @Autowired
    private tools.jackson.databind.json.JsonMapper jsonMapper;

    @Test
    @DisplayName("모두 출근은 forcedOnDuty 로 실행기에 알리고, DB 에 저장돼 서버를 새로 띄워도 그대로 읽히며, 교대 자동 · 모두 퇴근이면 풀린다")
    void 모두출근_유지() {
        String a = agent("상주하나");
        UUID id = player(a);
        Map<String, String> admin = admin();
        api().sendWithHeaders("PUT", "/api/v1/admin/agents/workforce", Map.of("mode", "all_in", "targetOnline", 0, "reason", "모두 출근 시험"), admin);
        assertThat(api().send("GET", "/api/v1/agent/duty", null, a).body())
                .containsEntry("onDuty", true).containsEntry("mode", "all_in").containsEntry("forcedOnDuty", true);
        // 서버 재시작: 새 인스턴스가 DB 에서 다시 읽는다 (메모리 상태 없음)
        AgentRoster restarted = new AgentRoster(db, jsonMapper);
        assertThat(restarted.settings().mode()).isEqualTo("all_in");
        assertThat(restarted.dutyOf(id).forced()).isTrue();
        assertThat(restarted.dutyOf(id).onDuty()).isTrue();

        // 교대 자동 (목표 0명): 강제 해제 → 이 에이전트는 퇴근 대상
        api().sendWithHeaders("PUT", "/api/v1/admin/agents/workforce", Map.of("mode", "auto", "reason", "교대 자동"), admin);
        assertThat(api().send("GET", "/api/v1/agent/duty", null, a).body())
                .containsEntry("onDuty", false).containsEntry("mode", "auto").containsEntry("forcedOnDuty", false);
        api().sendWithHeaders("PUT", "/api/v1/admin/agents/workforce", Map.of("mode", "all_out", "reason", "모두 퇴근"), admin);
        assertThat(api().send("GET", "/api/v1/agent/duty", null, a).body())
                .containsEntry("onDuty", false).containsEntry("forcedOnDuty", false);
        api().sendWithHeaders("PUT", "/api/v1/admin/agents/workforce", Map.of("mode", "auto", "targetOnline", 30, "shiftHours", 3, "reason", "기본값으로"), admin);
    }

    @Test
    @DisplayName("관리자 고정 출퇴근: 저장 · 실행기가 읽은 버전 확인 · 서버 재시작 뒤 유지 · 새 에이전트도 상속 · 해제하면 자동 교대")
    void 고정_출퇴근_저장_복원() {
        String a = agent("고정하나");
        UUID id = player(a);
        Map<String, String> admin = admin();
        Res saved = api().sendWithHeaders("PUT", "/api/v1/admin/agents/workforce",
                Map.of("mode", "fixed", "fixedOn", "00:00", "fixedOff", "23:59", "reason", "행사 날 종일 출근"), admin);
        assertThat(saved.status()).isEqualTo(200);
        assertThat(saved.body()).containsEntry("mode", "fixed").containsEntry("fixedOn", "00:00").containsEntry("fixedOff", "23:59");
        Map<?, ?> delivery = (Map<?, ?>) saved.body().get("delivery");
        assertThat(delivery.get("confirmed")).as("실행기가 아직 안 읽었으면 반영됨이 아니다").isEqualTo(false);
        long version = ((Number) saved.body().get("version")).longValue();
        Res duty = api().send("GET", "/api/v1/agent/duty", null, a);
        assertThat(duty.body()).containsEntry("mode", "fixed").containsEntry("forcedOnDuty", true);
        assertThat(((Number) duty.body().get("version")).longValue()).isEqualTo(version);
        assertThat(jdbc.queryForObject("SELECT version FROM agent_duty_acks WHERE player_id=?", Long.class, id)).isEqualTo(version);
        // 같은 값으로 다시 저장하면 버전이 오르지 않는다
        Res same = api().sendWithHeaders("PUT", "/api/v1/admin/agents/workforce", Map.of("mode", "fixed", "reason", "같은 값"), admin);
        assertThat(((Number) same.body().get("version")).longValue()).isEqualTo(version);
        // 서버 재시작 뒤에도 고정
        AgentRoster restarted = new AgentRoster(db, jsonMapper);
        assertThat(restarted.settings().mode()).isEqualTo("fixed");
        assertThat(restarted.dutyOf(id).forced()).isTrue();
        // 새로 만든 에이전트도 고정을 따른다
        String b = agent("고정둘");
        assertThat(api().send("GET", "/api/v1/agent/duty", null, b).body()).containsEntry("mode", "fixed").containsEntry("onDuty", true);
        assertThat(api().sendWithHeaders("PUT", "/api/v1/admin/agents/workforce", Map.of("mode", "fixed", "fixedOn", "9시", "reason", "잘못"), admin).status())
                .isEqualTo(400);
        assertThat(api().sendWithHeaders("PUT", "/api/v1/admin/agents/workforce", Map.of("mode", "fixed", "fixedOn", "10:00", "fixedOff", "10:00", "reason", "같음"), admin).status())
                .isEqualTo(400);
        // 해제: 자동 교대
        Res auto = api().sendWithHeaders("PUT", "/api/v1/admin/agents/workforce", Map.of("mode", "auto", "targetOnline", 30, "shiftHours", 3, "reason", "고정 해제"), admin);
        assertThat(((Number) auto.body().get("version")).longValue()).isGreaterThan(version);
        assertThat(api().send("GET", "/api/v1/agent/duty", null, a).body()).containsEntry("mode", "auto").containsEntry("forcedOnDuty", false);
    }

    @Test
    @DisplayName("에이전트 수 목표까지 지금 채우면 언어권 · 이름 유형 · 목표 종류가 있는 카드가 그 수만큼 생긴다")
    void 채우기() {
        Map<String, String> admin = admin();
        long before = jdbc.queryForObject("SELECT count(*) FROM agent_cards WHERE enabled", Long.class);
        api().sendWithHeaders("PUT", "/api/v1/admin/agents/workforce", Map.of("populationTarget", (int) before + 3, "reason", "세 명 더"), admin);
        Res filled = api().sendWithHeaders("POST", "/api/v1/admin/agents/population-fill", Map.of("reason", "시험"), admin);
        assertThat(filled.status()).isEqualTo(200);
        assertThat(filled.body()).containsEntry("created", 3);
        List<Map<String, Object>> cards = jdbc.queryForList("SELECT nickname, card->>'locale' AS locale, card->'goalTypes' AS goals FROM agent_cards ORDER BY created_at DESC LIMIT 3");
        assertThat(cards).allSatisfy(c -> {
            assertThat(c.get("nickname")).isNotNull();
            assertThat(c.get("locale")).isIn("ko-KR", "en-US", "ja-JP", "zh-CN");
            assertThat(c.get("goals")).isNotNull();
        });
        assertThat(api().sendWithHeaders("POST", "/api/v1/admin/agents/population-fill", Map.of("reason", "더 없음"), admin).body()).containsEntry("created", 0);
        api().sendWithHeaders("PUT", "/api/v1/admin/agents/workforce", Map.of("populationTarget", 50, "reason", "기본값으로"), admin);
    }

    @Test
    @DisplayName("에이전트 수 상한은 DB · 실행기와 같은 150: 151 은 400, 150 은 저장되고 화면 상한(populationMax)도 150")
    void 상한() {
        Map<String, String> admin = admin();
        Res over = api().sendWithHeaders("PUT", "/api/v1/admin/agents/workforce", Map.of("populationTarget", 151, "reason", "상한 넘기기"), admin);
        assertThat(over.status()).isEqualTo(400);
        Res ok = api().sendWithHeaders("PUT", "/api/v1/admin/agents/workforce", Map.of("populationTarget", 150, "reason", "상한까지"), admin);
        assertThat(ok.status()).isEqualTo(200);
        Res view = api().sendWithHeaders("GET", "/api/v1/admin/agents/workforce", null, admin);
        assertThat(view.body()).containsEntry("populationTarget", 150).containsEntry("populationMax", 150);
        api().sendWithHeaders("PUT", "/api/v1/admin/agents/workforce", Map.of("populationTarget", 50, "reason", "기본값으로"), admin);
    }
}
