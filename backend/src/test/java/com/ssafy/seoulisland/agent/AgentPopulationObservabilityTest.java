package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.util.ArrayDeque;
import java.util.Deque;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.UUID;
import java.util.function.Supplier;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.npc.NpcThinkBridge;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

/**
 * 에이전트 수 채우기 관측성 (2026-11-07): 오류를 조용히 버리지 않음 · 닉네임 겹침만 제한 횟수 다시 · 오류 코드 기록 ·
 * 관리자 상태 화면 · 로그와 기록에 비밀번호 · 개인정보가 없음. 저장 단계(AgentAccounts)만 가짜로 바꿔 실패를 만든다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "app.agents.login-ids=agenttesta,agenttestb")
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
@ExtendWith(OutputCaptureExtension.class)
class AgentPopulationObservabilityTest {

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private JdbcClient db;

    @Autowired
    private AgentGenerator generator;

    @Autowired
    private ObjectProvider<Island> island;

    @MockitoBean
    private NpcThinkBridge brain;

    private static final String SECRET_PASSWORD = "pw-Secret-9931";
    private static final String HUMAN_NICK = "비밀사람닉";

    /** 저장 단계 결과를 차례로 정한 가짜 계정 저장소. 각 단계는 성공(null) 또는 던질 예외 */
    private AgentAccounts accountsThat(List<Supplier<RuntimeException>> steps) {
        AgentAccounts accounts = mock(AgentAccounts.class);
        when(accounts.players()).thenReturn(List.of());
        when(accounts.agentIdsAmong(any())).thenReturn(java.util.Set.of());
        Deque<Supplier<RuntimeException>> queue = new ArrayDeque<>(steps);
        doAnswer(inv -> {
            Supplier<RuntimeException> next = queue.isEmpty() ? null : queue.poll();
            RuntimeException e = next == null ? null : next.get();
            if (e != null) throw e;
            @SuppressWarnings("unchecked")
            Map<String, Object> card = (Map<String, Object>) inv.getArgument(0);
            return Map.of("loginId", "agent" + UUID.randomUUID().toString().replace("-", "").substring(0, 12), "nickname", card.get("nickname"), "card", card);
        }).when(accounts).createFullCard(any());
        return accounts;
    }

    private void target(int n) {
        jdbc.update("UPDATE agent_workforce SET population_target=? WHERE id=1", n);
    }

    private long cards() {
        return jdbc.queryForObject("SELECT count(*) FROM agent_cards WHERE enabled", Long.class);
    }

    @Test
    @DisplayName("닉네임 겹침은 다시 시도해 성공하고, DB 오류는 코드로 남는다 · 로그와 기록에 비밀번호 · 사람 닉네임 · 예외 원문이 없다")
    @SuppressWarnings("unchecked")
    void 겹침_재시도와_DB_오류(CapturedOutput output) {
        long before = cards();
        target((int) before + 2);
        try {
            AgentAccounts accounts = accountsThat(List.of(
                    () -> new ApiProblem(409, "SIMILAR_NICKNAME", "이미 있는 닉네임과 숫자만 다릅니다."),
                    () -> null,
                    () -> new DataAccessResourceFailureException("connection refused password=" + SECRET_PASSWORD + " Key (nickname)=(" + HUMAN_NICK + ")")));
            AgentAutoPopulation pop = new AgentAutoPopulation(db, accounts, generator, island, true);

            Map<String, Object> r = pop.fill(10, new Random(3), "admin");

            assertThat(r).containsEntry("created", 1).containsEntry("failed", 1).containsEntry("retried", 1);
            assertThat((Map<String, Object>) r.get("failures")).containsEntry("DB_ERROR", 1);
            assertThat((Map<String, Object>) r.get("lastFailure")).containsEntry("code", "DB_ERROR");
            Map<String, Object> row = jdbc.queryForMap("SELECT * FROM agent_population_runs ORDER BY id DESC LIMIT 1");
            assertThat(row.get("created")).isEqualTo(1);
            assertThat(row.get("failed")).isEqualTo(1);
            assertThat(row.get("retried")).isEqualTo(1);
            assertThat(row.get("last_failure_code")).isEqualTo("DB_ERROR");
            assertThat(String.valueOf(row.get("last_failure_reason"))).doesNotContain(SECRET_PASSWORD, HUMAN_NICK, "password");
            assertThat(output.getAll()).contains("event=agent_population_create_failed code=DB_ERROR")
                    .doesNotContain(SECRET_PASSWORD).doesNotContain(HUMAN_NICK).doesNotContain("connection refused");
        } finally {
            target(50);
        }
    }

    @Test
    @DisplayName("닉네임이 계속 겹치면 제한 횟수 뒤 실패 코드, 카드 검사 거절 · 서버 오류도 각자 코드로 (조용히 버리지 않음)")
    @SuppressWarnings("unchecked")
    void 실패_분류(CapturedOutput output) {
        long before = cards();
        target((int) before + 3);
        try {
            List<Supplier<RuntimeException>> steps = new java.util.ArrayList<>();
            for (int i = 0; i <= AgentAutoPopulation.NICKNAME_RETRIES; i++)
                steps.add(() -> new DataIntegrityViolationException("duplicate key value violates unique constraint (" + HUMAN_NICK + ")"));
            steps.add(() -> new ApiProblem(400, "INVALID_CARD", "목표 종류는 1~3개입니다."));
            steps.add(() -> new IllegalStateException("boom " + SECRET_PASSWORD));
            AgentAutoPopulation pop = new AgentAutoPopulation(db, accountsThat(steps), generator, island, true);

            Map<String, Object> r = pop.fill(10, new Random(5), "schedule");

            assertThat(r).containsEntry("created", 0).containsEntry("failed", 3).containsEntry("retried", AgentAutoPopulation.NICKNAME_RETRIES);
            assertThat((Map<String, Object>) r.get("failures")).containsEntry("NICKNAME_RETRY_EXHAUSTED", 1)
                    .containsEntry("VALIDATION", 1).containsEntry("SERVER_ERROR", 1);
            assertThat((Map<String, Object>) r.get("lastFailure")).containsEntry("code", "SERVER_ERROR");
            assertThat(jdbc.queryForObject("SELECT trigger FROM agent_population_runs ORDER BY id DESC LIMIT 1", String.class)).isEqualTo("schedule");
            assertThat(output.getAll()).contains("code=NICKNAME_RETRY_EXHAUSTED", "code=VALIDATION", "code=SERVER_ERROR")
                    .doesNotContain(SECRET_PASSWORD).doesNotContain(HUMAN_NICK);
        } finally {
            target(50);
        }
    }

    @Test
    @DisplayName("분류: 같은/비슷한 닉네임 · DB 고유 키만 겹침, 나머지는 검사 · DB · 서버 오류 (예외 원문을 이유에 안 넣음)")
    void 분류() {
        assertThat(AgentAutoPopulation.isNicknameClash(new ApiProblem(409, "ALREADY_EXISTS", "x"))).isTrue();
        assertThat(AgentAutoPopulation.isNicknameClash(new ApiProblem(409, "SIMILAR_NICKNAME", "x"))).isTrue();
        assertThat(AgentAutoPopulation.isNicknameClash(new DataIntegrityViolationException("dup"))).isTrue();
        assertThat(AgentAutoPopulation.isNicknameClash(new ApiProblem(400, "BANNED_NICKNAME", "x"))).isFalse();
        assertThat(AgentAutoPopulation.isNicknameClash(new DataAccessResourceFailureException("down"))).isFalse();
        assertThat(AgentAutoPopulation.classify(new DataAccessResourceFailureException("pw=" + SECRET_PASSWORD)).reason()).doesNotContain(SECRET_PASSWORD);
        assertThat(AgentAutoPopulation.classify(new RuntimeException(HUMAN_NICK)).reason()).doesNotContain(HUMAN_NICK);
        assertThat(AgentAutoPopulation.classify(new ApiProblem(400, "INVALID_CARD", "목표 종류는 1~3개입니다.")).code())
                .isEqualTo(AgentAutoPopulation.Failure.VALIDATION);
    }

    @Test
    @DisplayName("자동 채우기는 생성기가 뽑은 한국어 · 영어 · 일본어 · 중국어권과 서로 다른 성향을 보존한다")
    void 자동_채우기_다양성() {
        long before = cards();
        target((int) before + 40);
        try {
            List<Map<String, Object>> captured = new java.util.ArrayList<>();
            AgentAccounts accounts = mock(AgentAccounts.class);
            when(accounts.players()).thenReturn(List.of());
            when(accounts.agentIdsAmong(any())).thenReturn(java.util.Set.of());
            doAnswer(inv -> {
                @SuppressWarnings("unchecked")
                Map<String, Object> card = new java.util.LinkedHashMap<>((Map<String, Object>) inv.getArgument(0));
                captured.add(card);
                return Map.of("loginId", "agent" + captured.size(), "nickname", card.get("nickname"), "card", card);
            }).when(accounts).createFullCard(any());

            Map<String, Object> result = new AgentAutoPopulation(db, accounts, generator, island, true)
                    .fill(40, new Random(17), "admin");

            assertThat(result).containsEntry("created", 40);
            assertThat(captured).extracting(c -> c.get("locale")).contains("ko-KR", "en-US", "ja-JP", "zh-CN");
            assertThat(captured).extracting(c -> c.get("nicknameStyle")).doesNotContainNull();
            assertThat(captured.stream().map(c -> c.get("stats")).distinct().count()).isGreaterThan(20);
        } finally {
            target(50);
        }
    }

    @Test
    @DisplayName("관리자 상태 화면: 목표 · 카드 수 · 접속 수 · 최근 성공/실패 · 마지막 실패 이유, 관리자만")
    @SuppressWarnings("unchecked")
    void 상태() {
        jdbc.update("""
                INSERT INTO agent_population_runs(trigger,target,before_count,needed,created,failed,retried,last_failure_code,last_failure_reason)
                VALUES ('schedule',50,40,10,7,3,2,'DB_ERROR','DB 저장 · 조회 오류 (CannotGetJdbcConnectionException)')
                """);
        jdbc.update("""
                INSERT INTO agent_population_runs(at,trigger,target,before_count,needed,created,failed,retried)
                VALUES (now() - interval '20 days','schedule',50,0,10,10,0,0)
                """);
        ApiClient api = new ApiClient(port);
        String admin = api.newSession();
        UUID id = UUID.fromString((String) api.send("GET", "/api/v1/me", null, admin).child("player").get("id"));
        jdbc.update("UPDATE accounts SET role = 'ADMIN' WHERE id = (SELECT account_id FROM players WHERE id = ?)", id);

        Res r = api.send("GET", "/api/v1/admin/agents/population-status", null, admin);
        assertThat(r.status()).isEqualTo(200);
        assertThat(r.body()).containsKeys("target", "cards", "allCards", "online", "recent", "lastRun", "lastFailure");
        Map<String, Object> recent = (Map<String, Object>) r.body().get("recent");
        assertThat(((Number) recent.get("failed")).longValue()).isGreaterThanOrEqualTo(3);
        assertThat(((Map<String, Object>) r.body().get("lastFailure")).get("code")).isNotNull();
        assertThat(api.send("GET", "/api/v1/admin/agents/population-status", null, api.newSession()).status()).isEqualTo(403);
    }
}
