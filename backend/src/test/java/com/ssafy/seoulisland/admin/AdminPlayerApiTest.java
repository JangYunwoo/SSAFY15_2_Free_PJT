package com.ssafy.seoulisland.admin;

import static org.assertj.core.api.Assertions.assertThat;

import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.AdminFixtures.Who;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;
import com.ssafy.seoulisland.racing.league.RacingRewardService;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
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

/** 관리자 유저 조회 · 코인 지급과 회수 · 개인정보 보기 · 감사 로그. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AdminPlayerApiTest {

    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    RacingRewardService racingRewards;

    private ApiClient api() {
        return new ApiClient(port);
    }

    private AdminFixtures fx() {
        return new AdminFixtures(api(), jdbc);
    }

    private Res adjust(Who admin, Who target, Object amount, String key) {
        Map<String, String> headers = new HashMap<>(fx().headers(admin));
        headers.put("Idempotency-Key", key);
        return api().sendWithHeaders("POST", "/api/v1/admin/players/" + target.playerId() + "/coin-adjustments",
                Map.of("amount", amount, "reason", "테스트 보상", "mail", true, "publicReason", "점검 보상"), headers);
    }

    private long balance(Who who) {
        return jdbc.queryForObject("SELECT coin_balance FROM players WHERE id = ?", Long.class, who.playerId());
    }

    private static String key() {
        return "k-" + UUID.randomUUID();
    }

    @Test
    @DisplayName("닉네임 일부 · 로그인 id · 플레이어 id 로 찾고, 상세는 로그인 id 를 가린다")
    void 검색과_상세() {
        Who admin = fx().admin();
        Who target = fx().member();
        String nickname = jdbc.queryForObject("SELECT nickname FROM players WHERE id = ?", String.class, target.playerId());

        for (String q : List.of(nickname.substring(1, 5), target.loginId(), target.playerId().toString())) {
            Res found = api().send("GET", "/api/v1/admin/players?q=" + q, null, admin.cookie());
            assertThat(found.status()).isEqualTo(200);
            assertThat(found.list("players")).as(q).anySatisfy(p -> assertThat(((Map<?, ?>) p).get("id")).isEqualTo(target.playerId().toString()));
        }
        Res detail = api().send("GET", "/api/v1/admin/players/" + target.playerId(), null, admin.cookie());
        assertThat(detail.status()).isEqualTo(200);
        assertThat((String) detail.body().get("loginId")).startsWith(target.loginId().substring(0, 2)).contains("*")
                .isNotEqualTo(target.loginId());
        assertThat(detail.body()).containsKeys("coinBalance", "ledger", "sessions", "online");
        // % 와 _ 는 그대로 글자로 찾는다 (전부 나오지 않게)
        assertThat(api().send("GET", "/api/v1/admin/players?q=%25", null, admin.cookie()).list("players")).isEmpty();
    }

    @Test
    @DisplayName("회원 목록은 50명씩 페이징하고 총 건수와 페이지 수를 준다")
    void memberListPagination() {
        Who admin = fx().admin();
        Set<String> expected = new HashSet<>();
        for (int i = 0; i < 51; i++) {
            UUID account = UUID.randomUUID();
            UUID player = UUID.randomUUID();
            String login = "paging-user-" + i;
            jdbc.update("INSERT INTO accounts(id, role, status) VALUES (?, 'USER', 'SUSPENDED')", account);
            jdbc.update("INSERT INTO auth_identities(id, account_id, provider, provider_subject, password_hash) VALUES (?, ?, 'LOCAL', ?, 'test')",
                    UUID.randomUUID(), account, login);
            jdbc.update("INSERT INTO players(id, account_id, nickname) VALUES (?, ?, ?)", player, account, login);
            expected.add(player.toString());
        }

        Res first = api().send("GET", "/api/v1/admin/players?q=paging-user&filter=all&sort=recent&offset=0", null, admin.cookie());
        Res second = api().send("GET", "/api/v1/admin/players?q=paging-user&filter=all&sort=recent&offset=50", null, admin.cookie());

        assertThat(first.status()).isEqualTo(200);
        assertThat(first.list("players")).hasSize(50);
        assertThat(first.body()).containsEntry("page", 1).containsEntry("pageSize", 50)
                .containsEntry("totalElements", 51).containsEntry("totalPages", 2).containsEntry("hasMore", true);
        assertThat(second.list("players")).hasSize(1);
        assertThat(second.body()).containsEntry("page", 2).containsEntry("totalPages", 2).containsEntry("hasMore", false);

        Set<String> actual = new HashSet<>();
        for (Object row : first.list("players")) actual.add(((Map<?, ?>) row).get("id").toString());
        for (Object row : second.list("players")) actual.add(((Map<?, ?>) row).get("id").toString());
        assertThat(actual).containsExactlyInAnyOrderElementsOf(expected);
    }

    @Test
    @DisplayName("회원 목록은 삭제 계정을 기본 제외하고 현황과 삭제 필터를 제공한다")
    void memberSummaryAndDeletedFilter() {
        Who admin = fx().admin();
        Who active = fx().member();
        Who experiment = fx().member();
        Who deleted = fx().member();
        // 계정 유형은 서버가 명시적으로 저장한 값: 닉네임이 bot 처럼 생겨도 실제 유저는 실제 유저 (터미널 2 §3)
        Who botLookingHuman = fx().member();
        jdbc.update("UPDATE players SET nickname = 'bot18' WHERE id = ?", botLookingHuman.playerId());
        jdbc.update("UPDATE accounts SET account_type = 'GUEST_BOT' WHERE id = (SELECT account_id FROM players WHERE id = ?)", experiment.playerId());
        jdbc.update("UPDATE accounts SET status = 'DELETED' WHERE id = (SELECT account_id FROM players WHERE id = ?)",
                deleted.playerId());

        Res defaultList = api().send("GET", "/api/v1/admin/players", null, admin.cookie());
        assertThat(defaultList.status()).isEqualTo(200);
        assertThat(defaultList.list("players")).anySatisfy(p ->
                assertThat(((Map<?, ?>) p).get("id")).isEqualTo(active.playerId().toString()));
        assertThat(defaultList.list("players")).noneSatisfy(p ->
                assertThat(((Map<?, ?>) p).get("id")).isEqualTo(deleted.playerId().toString()));
        assertThat(defaultList.list("players")).noneSatisfy(p ->
                assertThat(((Map<?, ?>) p).get("id")).isEqualTo(experiment.playerId().toString()));
        assertThat(defaultList.list("players")).anySatisfy(p -> {
            assertThat(((Map<?, ?>) p).get("id")).isEqualTo(botLookingHuman.playerId().toString());
            assertThat(((Map<?, ?>) p).get("accountType")).isEqualTo("REAL_USER");
        });
        assertThat(defaultList.body()).containsEntry("accountType", "REAL_USER");
        long expectedDeleted = jdbc.queryForObject("SELECT count(*) FROM players p JOIN accounts a ON a.id=p.account_id WHERE a.status = 'DELETED'", Long.class);
        long expectedAdmins = jdbc.queryForObject("SELECT count(*) FROM players p JOIN accounts a ON a.id=p.account_id WHERE a.status = 'ACTIVE' AND a.role = 'ADMIN'", Long.class);
        long expectedUsers = jdbc.queryForObject("SELECT count(*) FROM players p JOIN accounts a ON a.id=p.account_id WHERE a.status = 'ACTIVE' AND a.account_type = 'REAL_USER'", Long.class);
        Map<?, ?> summary = (Map<?, ?>) defaultList.body().get("summary");
        assertThat(((Number) summary.get("deletedAccounts")).longValue()).isEqualTo(expectedDeleted);
        assertThat(((Number) summary.get("activeAdmins")).longValue()).isEqualTo(expectedAdmins);
        assertThat(((Number) summary.get("activeUsers")).longValue()).isEqualTo(expectedUsers);
        assertThat(((Number) summary.get("experimentAccounts")).longValue()).isGreaterThanOrEqualTo(1);
        assertThat(defaultList.body()).containsKey("updatedAt");

        Res deletedList = api().send("GET", "/api/v1/admin/players?filter=deleted", null, admin.cookie());
        assertThat(deletedList.list("players")).anySatisfy(p ->
                assertThat(((Map<?, ?>) p).get("id")).isEqualTo(deleted.playerId().toString()));

        Res experimentList = api().send("GET", "/api/v1/admin/players?filter=experiment", null, admin.cookie());
        assertThat(experimentList.list("players")).anySatisfy(p -> {
            Map<?, ?> row = (Map<?, ?>) p;
            assertThat(row.get("id")).isEqualTo(experiment.playerId().toString());
            assertThat(row.get("experimentAccount")).isEqualTo(true);
        });
        assertThat(api().send("GET", "/api/v1/admin/players/" + experiment.playerId(), null, admin.cookie()).body())
                .containsEntry("experimentAccount", true);
    }

    @Test
    @DisplayName("계정 유형 탭: 기본은 실제 유저만, AI · 관리자 · 시험 탭은 따로, 유형별 현황은 한 계정을 한 번만 센다")
    void accountTypeTabs() {
        Who admin = fx().admin();
        Who human = fx().member();
        Who agent = fx().member();
        // 이미 가입한 로그인 ID 에 카드를 붙여도 에이전트가 된다 (트리거)
        jdbc.update("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?,?,CAST('{}' AS jsonb))", agent.loginId(),
                "탭" + agent.loginId().substring(1, 7));
        String agentNick = jdbc.queryForObject("SELECT nickname FROM players WHERE id = ?", String.class, agent.playerId());
        String humanNick = jdbc.queryForObject("SELECT nickname FROM players WHERE id = ?", String.class, human.playerId());
        assertThat(jdbc.queryForObject("SELECT account_type FROM accounts WHERE id = ?", String.class, agent.accountId())).isEqualTo("AI_AGENT");
        assertThat(jdbc.queryForObject("SELECT account_type FROM accounts WHERE id = ?", String.class, admin.accountId())).isEqualTo("ADMIN");

        Res users = api().send("GET", "/api/v1/admin/players?q=" + agentNick, null, admin.cookie());
        assertThat(users.list("players")).isEmpty();
        Res humans = api().send("GET", "/api/v1/admin/players?q=" + humanNick, null, admin.cookie());
        assertThat(humans.list("players")).singleElement().satisfies(p -> assertThat(((Map<?, ?>) p).get("accountType")).isEqualTo("REAL_USER"));
        Res agents = api().send("GET", "/api/v1/admin/players?type=AI_AGENT&q=" + agentNick, null, admin.cookie());
        assertThat(agents.body()).containsEntry("accountType", "AI_AGENT");
        assertThat(agents.list("players")).singleElement().satisfies(p -> assertThat(((Map<?, ?>) p).get("accountType")).isEqualTo("AI_AGENT"));
        Res admins = api().send("GET", "/api/v1/admin/players?type=ADMIN", null, admin.cookie());
        assertThat(admins.list("players")).allSatisfy(p -> assertThat(((Map<?, ?>) p).get("accountType")).isEqualTo("ADMIN"));
        Res unknown = api().send("GET", "/api/v1/admin/players?type=NOPE&q=" + agentNick, null, admin.cookie());
        assertThat(unknown.body()).containsEntry("accountType", "REAL_USER");
        assertThat(unknown.list("players")).isEmpty();

        Map<?, ?> summary = (Map<?, ?>) users.body().get("summary");
        Map<?, ?> byType = (Map<?, ?>) summary.get("byType");
        long sum = byType.values().stream().mapToLong(v -> ((Number) ((Map<?, ?>) v).get("total")).longValue()).sum();
        assertThat(sum).isEqualTo(((Number) summary.get("totalAccounts")).longValue());
        long agentsActive = jdbc.queryForObject("SELECT count(*) FROM players p JOIN accounts a ON a.id=p.account_id WHERE a.status='ACTIVE' AND a.account_type='AI_AGENT'", Long.class);
        assertThat(((Number) summary.get("activeAgents")).longValue()).isEqualTo(agentsActive);
        // 관리자 역할을 빼면 실제 유저로 돌아간다
        jdbc.update("UPDATE accounts SET role = 'USER' WHERE id = ?", admin.accountId());
        assertThat(jdbc.queryForObject("SELECT account_type FROM accounts WHERE id = ?", String.class, admin.accountId())).isEqualTo("REAL_USER");
    }

    @Test
    @DisplayName("가린 로그인 id 보기는 감사 로그에 남는다 (사유 없으면 CS 조회)")
    void 개인정보_보기() {
        Who admin = fx().admin();
        Who target = fx().member();
        Res res = fx().call(admin, "POST", "/api/v1/admin/players/" + target.playerId() + "/identity", Map.of());
        assertThat(res.status()).isEqualTo(200);
        assertThat(res.body().toString()).contains(target.loginId());
        assertThat(jdbc.queryForObject("""
                SELECT reason FROM admin_actions WHERE admin_player_id = ? AND action = 'PII_REVEAL' AND target_id = ?
                """, String.class, admin.playerId(), target.playerId().toString())).isEqualTo("CS 조회");
    }

    @Test
    @DisplayName("지급: 잔액 · 원장 · 감사 로그 · 폰 메일이 한 번에, 같은 키로 다시 눌러도 한 번만")
    void 지급과_멱등() {
        Who admin = fx().admin();
        Who target = fx().member();
        long before = balance(target);
        String k = key();

        Res first = adjust(admin, target, 5_000, k);
        assertThat(first.status()).as(first.body().toString()).isEqualTo(201);
        assertThat(first.body().get("balanceAfter")).isEqualTo(Long.toString(before + 5_000));
        Res again = adjust(admin, target, 5_000, k);
        assertThat(again.status()).isEqualTo(201);
        assertThat(again.body().get("transactionId")).isEqualTo(first.body().get("transactionId"));

        assertThat(balance(target)).isEqualTo(before + 5_000);
        assertThat(jdbc.queryForObject("""
                SELECT count(*) FROM coin_transactions WHERE player_id = ? AND reason_type = 'ADMIN_ADJUSTMENT'
                """, Long.class, target.playerId())).isEqualTo(1);
        Map<String, Object> audit = jdbc.queryForMap("""
                SELECT reason, business_operation_id, payload->>'amount' AS amount FROM admin_actions
                 WHERE admin_player_id = ? AND action = 'COIN_ADJUST'
                """, admin.playerId());
        assertThat(audit.get("reason")).isEqualTo("테스트 보상");
        assertThat(audit.get("business_operation_id")).isNotNull();
        assertThat(audit.get("amount")).isEqualTo("5000");
        Map<String, Object> mail = jdbc.queryForMap("SELECT kind, body FROM player_mail WHERE player_id = ? ORDER BY id DESC LIMIT 1",
                target.playerId());
        assertThat(mail.get("kind")).isEqualTo("ADMIN_NOTICE");
        assertThat((String) mail.get("body")).contains("+5,000냥").contains("점검 보상");
        // 같은 키에 다른 금액은 거절
        assertThat(adjust(admin, target, 6_000, k).code()).isEqualTo("IDEMPOTENCY_KEY_REUSED");
    }

    @Test
    @DisplayName("회수는 잔액까지만: 넘으면 409 이고 아무것도 바뀌지 않는다")
    void 회수_잔액_초과() {
        Who admin = fx().admin();
        Who target = fx().member();
        assertThat(adjust(admin, target, 1_000, key()).status()).isEqualTo(201);
        long now = balance(target);

        Res over = adjust(admin, target, -(now + 1), key());
        assertThat(over.status()).isEqualTo(409);
        assertThat(over.code()).isEqualTo("INSUFFICIENT_COIN");
        assertThat(balance(target)).isEqualTo(now);

        Res ok = adjust(admin, target, -now, key());
        assertThat(ok.status()).isEqualTo(201);
        assertThat(balance(target)).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM admin_actions WHERE admin_player_id = ? AND action = 'COIN_ADJUST'",
                Long.class, admin.playerId())).isEqualTo(2);
    }

    @Test
    @DisplayName("냥 조정은 signed 64-bit 전체 범위를 정확히 처리하고 오버플로를 거절")
    void signed_64_bit_범위() {
        Who admin = fx().admin();
        Who target = fx().member();
        long amountToMax = Long.MAX_VALUE - balance(target);
        Res max = adjust(admin, target, Long.toString(amountToMax), key());
        assertThat(max.status()).isEqualTo(201);
        assertThat(max.body().get("balanceAfter")).isEqualTo(Long.toString(Long.MAX_VALUE));
        Res overflow = adjust(admin, target, "1", key());
        assertThat(overflow.status()).isEqualTo(409);
        assertThat(overflow.code()).isEqualTo("COIN_RANGE_EXCEEDED");
        assertThat(balance(target)).isEqualTo(Long.MAX_VALUE);
        Res zero = adjust(admin, target, Long.toString(-Long.MAX_VALUE), key());
        assertThat(zero.status()).isEqualTo(201);
        assertThat(zero.body().get("balanceAfter")).isEqualTo("0");
        assertThat(balance(target)).isZero();
    }

    @Test
    @DisplayName("Idempotency-Key 가 없거나 사유가 비면 거절")
    void 입력_검증() {
        Who admin = fx().admin();
        Who target = fx().member();
        Res noKey = api().sendWithHeaders("POST", "/api/v1/admin/players/" + target.playerId() + "/coin-adjustments",
                Map.of("amount", 10, "reason", "확인"), fx().headers(admin));
        assertThat(noKey.code()).isEqualTo("INVALID_REQUEST");
        assertThat(noKey.details().get("field")).isEqualTo("Idempotency-Key");
        Map<String, String> headers = new HashMap<>(fx().headers(admin));
        headers.put("Idempotency-Key", key());
        Res noReason = api().sendWithHeaders("POST", "/api/v1/admin/players/" + target.playerId() + "/coin-adjustments",
                Map.of("amount", 10, "reason", " "), headers);
        assertThat(noReason.status()).isEqualTo(400);
        assertThat(adjust(admin, target, 0, key()).code()).isEqualTo("INVALID_AMOUNT");
    }

    @Test
    @DisplayName("관리자는 20자 이하 칭호와 색을 지정·수정·해제하고 모든 이름표 API에 바로 반영한다")
    void 관리자_칭호() {
        Who admin = fx().admin();
        Who target = fx().member();
        String path = "/api/v1/admin/players/" + target.playerId() + "/title";

        Res set = fx().call(admin, "PUT", path, Map.of("title", "동글서울 개척자", "color", "#8b5cf6", "colorTarget", "NAME", "effect", "SHINE", "reason", "이벤트 우승"));
        assertThat(set.status()).as(set.body().toString()).isEqualTo(200);
        assertThat(set.body()).containsEntry("title", "동글서울 개척자").containsEntry("color", "#8B5CF6").containsEntry("colorTarget", "NAME").containsEntry("effect", "SHINE");

        Res detail = api().send("GET", "/api/v1/admin/players/" + target.playerId(), null, admin.cookie());
        Map<?, ?> customTitle = (Map<?, ?>) detail.body().get("customTitle");
        assertThat(customTitle.get("title")).isEqualTo("동글서울 개척자");
        assertThat(customTitle.get("color")).isEqualTo("#8B5CF6");
        assertThat(customTitle.get("colorTarget")).isEqualTo("NAME");
        assertThat(customTitle.get("effect")).isEqualTo("SHINE");
        assertThat(racingRewards.titles(java.time.Instant.now())).anySatisfy(row -> {
            assertThat(row.playerId()).isEqualTo(target.playerId());
            assertThat(row.title()).isEqualTo("동글서울 개척자");
            assertThat(row.color()).isEqualTo("#8B5CF6");
            assertThat(row.colorTarget()).isEqualTo("NAME");
            assertThat(row.effect()).isEqualTo("SHINE");
            assertThat(row.custom()).isTrue();
        });

        Res changed = fx().call(admin, "PUT", path, Map.of("title", "챔피언", "color", "#112233", "colorTarget", "TITLE", "effect", "NONE", "reason", "표기 수정"));
        assertThat(changed.body()).containsEntry("title", "챔피언").containsEntry("color", "#112233").containsEntry("effect", "NONE");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM player_custom_titles WHERE player_id = ?", Long.class, target.playerId())).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT effect FROM player_custom_titles WHERE player_id = ?", String.class, target.playerId())).isEqualTo("NONE");

        Res removed = fx().call(admin, "DELETE", path, Map.of("reason", "기간 종료"));
        assertThat(removed.body()).containsEntry("removed", true);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM player_custom_titles WHERE player_id = ?", Long.class, target.playerId())).isZero();
        assertThat(jdbc.queryForList("SELECT action FROM admin_actions WHERE target_id = ? ORDER BY created_at", String.class, target.playerId().toString()))
                .containsExactly("PLAYER_TITLE_SET", "PLAYER_TITLE_SET", "PLAYER_TITLE_REMOVE");
    }

    @Test
    @DisplayName("관리자는 칭호 없이 이름 색상만 꾸밀 수 있다")
    void 관리자_이름만_꾸미기() {
        Who admin = fx().admin();
        Who target = fx().member();
        String path = "/api/v1/admin/players/" + target.playerId() + "/title";

        Res set = fx().call(admin, "PUT", path, Map.of("title", "", "color", "#2563EB", "colorTarget", "NAME", "reason", "운영 꾸미기"));
        assertThat(set.status()).as(set.body().toString()).isEqualTo(200);
        assertThat(set.body()).containsEntry("title", "").containsEntry("color", "#2563EB").containsEntry("colorTarget", "NAME");
        assertThat(racingRewards.titles(java.time.Instant.now())).anySatisfy(row -> {
            assertThat(row.playerId()).isEqualTo(target.playerId());
            assertThat(row.title()).isEmpty();
            assertThat(row.color()).isEqualTo("#2563EB");
            assertThat(row.colorTarget()).isEqualTo("NAME");
            assertThat(row.custom()).isTrue();
        });
    }

    @Test
    @DisplayName("칭호 모드의 빈 값·20자 초과·잘못된 색·빈 사유를 거절하고 일반 회원은 지정할 수 없다")
    void 칭호_입력과_권한() {
        Who admin = fx().admin();
        Who target = fx().member();
        String path = "/api/v1/admin/players/" + target.playerId() + "/title";
        assertThat(fx().call(admin, "PUT", path, Map.of("title", "", "color", "#112233", "reason", "x")).code()).isEqualTo("INVALID_TITLE");
        assertThat(fx().call(admin, "PUT", path, Map.of("title", "가".repeat(21), "color", "#112233", "reason", "x")).code()).isEqualTo("INVALID_TITLE");
        assertThat(fx().call(admin, "PUT", path, Map.of("title", "칭호", "color", "red", "reason", "x")).code()).isEqualTo("INVALID_TITLE_COLOR");
        assertThat(fx().call(admin, "PUT", path, Map.of("title", "칭호", "color", "#112233", "colorTarget", "ALL", "reason", "x")).code()).isEqualTo("INVALID_COLOR_TARGET");
        assertThat(fx().call(admin, "PUT", path, Map.of("title", "칭호", "color", "#112233", "effect", "FLASH", "reason", "x")).code()).isEqualTo("INVALID_TITLE_EFFECT");
        assertThat(fx().call(admin, "PUT", path, Map.of("title", "칭호", "color", "#112233", "reason", " ")).code()).isEqualTo("INVALID_REQUEST");
        assertThat(fx().call(fx().member(), "PUT", path, Map.of("title", "칭호", "color", "#112233", "reason", "x")).status()).isEqualTo(403);
    }

    @Test
    @DisplayName("감사 로그 조회: 대상별로 거르고 최신순")
    void 감사_로그_조회() {
        Who admin = fx().admin();
        Who target = fx().member();
        adjust(admin, target, 10, key());
        adjust(admin, target, 20, key());
        Res res = api().send("GET", "/api/v1/admin/audit?targetType=PLAYER&targetId=" + target.playerId(), null, admin.cookie());
        assertThat(res.status()).isEqualTo(200);
        List<Object> actions = res.list("actions");
        assertThat(actions).hasSize(2);
        assertThat(((Map<?, ?>) ((Map<?, ?>) actions.get(0)).get("payload")).get("amount")).isEqualTo("20");
    }
    @Test
    @DisplayName("F1 지급 켜기 · 끄기: 켜면 차고에 F1 한 대, 끄면 거두고, 다시 켜면 새 차")
    void f1Toggle() {
        Who admin = fx().admin();
        Who target = fx().member();
        String path = "/api/v1/admin/players/" + target.playerId() + "/f1";
        String active = """
                SELECT count(*) FROM owned_assets a JOIN vehicle_instances vi ON vi.owned_asset_id = a.id
                 WHERE a.owner_player_id = ? AND a.lifecycle_status = 'ACTIVE' AND vi.model_code = 'racing-f1'
                """;
        assertThat(api().send("GET", "/api/v1/admin/players/" + target.playerId(), null, admin.cookie()).body().get("f1")).isEqualTo(false);

        Res on = api().sendWithHeaders("PUT", path, Map.of("f1", true, "reason", "테스트"), fx().headers(admin));
        assertThat(on.status()).isEqualTo(200);
        assertThat(on.body().get("changed")).isEqualTo(1);
        assertThat(jdbc.queryForObject(active, Long.class, target.playerId())).isEqualTo(1);
        assertThat(jdbc.queryForObject("""
                SELECT vi.model_code FROM player_vehicle_selections s
                JOIN vehicle_instances vi ON vi.owned_asset_id=s.vehicle_asset_id
                WHERE s.player_id=?
                """, String.class, target.playerId())).isEqualTo("racing-f1");
        assertThat(api().send("GET", "/api/v1/admin/players/" + target.playerId(), null, admin.cookie()).body().get("f1")).isEqualTo(true);
        // 이미 있으면 한 대 더 주지 않는다
        assertThat(api().sendWithHeaders("PUT", path, Map.of("f1", true, "reason", "테스트"), fx().headers(admin)).body().get("changed")).isEqualTo(0);

        Res off = api().sendWithHeaders("PUT", path, Map.of("f1", false, "reason", "테스트"), fx().headers(admin));
        assertThat(off.status()).isEqualTo(200);
        assertThat(off.body().get("changed")).isEqualTo(1);
        assertThat(jdbc.queryForObject(active, Long.class, target.playerId())).isZero();

        assertThat(api().sendWithHeaders("PUT", path, Map.of("f1", true, "reason", "테스트"), fx().headers(admin)).body().get("changed")).isEqualTo(1);
        assertThat(jdbc.queryForObject(active, Long.class, target.playerId())).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM admin_actions WHERE action = 'F1_VEHICLE_SET' AND target_id = ?",
                Long.class, target.playerId().toString())).isEqualTo(4);
        assertThat(api().sendWithHeaders("PUT", path, Map.of("reason", "테스트"), fx().headers(admin)).status()).isEqualTo(400);
    }
}
