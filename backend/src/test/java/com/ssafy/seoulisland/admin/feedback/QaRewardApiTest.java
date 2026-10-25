package com.ssafy.seoulisland.admin.feedback;

import static org.assertj.core.api.Assertions.assertThat;

import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.AdminFixtures.Who;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

/** 베타 테스터 QA 보상 (docs/designs/qa-pipeline.md §1). 기본 10 · 추가 10. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class QaRewardApiTest {

    private static final String TICKETS = "/api/v1/admin/tickets/";

    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

    private AdminFixtures fx() {
        return new AdminFixtures(new ApiClient(port), jdbc);
    }

    private UUID submit(Who who, String category, String title) {
        Res r = new ApiClient(port).send("POST", "/api/v1/feedback",
                Map.of("category", category, "title", title, "body", "재현: 차 타고 벽에 박으면 멈춤"), who.cookie());
        assertThat(r.status()).as(String.valueOf(r.body())).isEqualTo(201);
        return UUID.fromString(String.valueOf(r.body().get("id")));
    }

    private Who tester(Who admin) {
        Who t = fx().member();
        Res on = fx().call(admin, "PUT", "/api/v1/admin/players/" + t.playerId() + "/beta-tester",
                Map.of("betaTester", true, "reason", "1차 베타 초대"));
        assertThat(on.status()).as(String.valueOf(on.body())).isEqualTo(200);
        return t;
    }

    private long coins(Who who) {
        return jdbc.queryForObject("SELECT coin_balance FROM players WHERE id = ?", Long.class, who.playerId());
    }

    private int rewardRows(Who who) {
        return jdbc.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id = ? AND reason_type = 'QA_REWARD'",
                Integer.class, who.playerId());
    }

    @Test
    @DisplayName("받아들이면 기본 10, 좋은 신고면 추가 10. 상태를 오가도 한 번씩만")
    void 기본_추가_한번씩() {
        Who admin = fx().admin();
        Who t = tester(admin);
        UUID id = submit(t, "BUG", "벽에 끼임");
        long before = coins(t);

        assertThat(fx().call(admin, "PATCH", TICKETS + id, Map.of("good", true)).code())
                .as("NEW 에서는 좋은 신고 못 켬").isEqualTo("INVALID_TRANSITION");
        assertThat(coins(t)).isEqualTo(before);

        Res triaged = fx().call(admin, "PATCH", TICKETS + id, Map.of("status", "TRIAGED"));
        assertThat(triaged.status()).isEqualTo(200);
        assertThat(((Number) triaged.body().get("rewardCoins")).intValue()).isEqualTo(10);
        assertThat(coins(t)).isEqualTo(before + 10);

        Res good = fx().call(admin, "PATCH", TICKETS + id, Map.of("good", true));
        assertThat(good.body().get("good")).isEqualTo(true);
        assertThat(coins(t)).isEqualTo(before + 20);

        // 끄고 켜고 · 다른 칸으로 갔다 와도 다시 안 준다
        fx().call(admin, "PATCH", TICKETS + id, Map.of("good", false));
        fx().call(admin, "PATCH", TICKETS + id, Map.of("status", "WONTFIX"));
        fx().call(admin, "PATCH", TICKETS + id, Map.of("status", "RESOLVED", "good", true));
        assertThat(coins(t)).isEqualTo(before + 20);
        assertThat(rewardRows(t)).isEqualTo(2);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM player_mail WHERE player_id = ? AND data->>'type' = 'QA_REWARD'",
                Integer.class, t.playerId())).isEqualTo(2);

        Res mine = new ApiClient(port).send("GET", "/api/v1/me/feedback", null, t.cookie());
        assertThat(((Number) ((Map<?, ?>) mine.list("items").get(0)).get("rewardCoins")).intValue()).isEqualTo(20);
        assertThat(jdbc.queryForObject("SELECT payload->'qaReward'->>'BASE' FROM admin_actions WHERE action = 'TICKET_UPDATE' AND target_id = ? "
                + "AND payload->'qaReward' IS NOT NULL ORDER BY created_at LIMIT 1", String.class, id.toString())).isEqualTo("10");
    }

    @Test
    @DisplayName("베타 테스터가 아니거나 · 질문/이의 · 중복 · 관리자 본인 신고는 보상 없음")
    void 보상_없음() {
        Who admin = fx().admin();
        Who plain = fx().member();
        UUID p = submit(plain, "BUG", "일반 회원");
        fx().call(admin, "PATCH", TICKETS + p, Map.of("status", "RESOLVED"));
        assertThat(rewardRows(plain)).isZero();

        Who t = tester(admin);
        UUID q = submit(t, "QUESTION", "질문");
        fx().call(admin, "PATCH", TICKETS + q, Map.of("status", "TRIAGED"));
        UUID orig = submit(t, "BUG", "원본");
        UUID dup = submit(t, "BUG", "중복");
        fx().call(admin, "PATCH", TICKETS + dup, Map.of("duplicateOf", orig.toString()));
        assertThat(rewardRows(t)).isZero();

        jdbc.update("UPDATE players SET beta_tester = true WHERE id = ?", admin.playerId());
        UUID own = submit(admin, "BUG", "내가 낸 것");
        fx().call(admin, "PATCH", TICKETS + own, Map.of("status", "TRIAGED", "good", true));
        assertThat(rewardRows(admin)).as("관리자 본인 신고").isZero();
    }

    @Test
    @DisplayName("베타 테스터 켜기 · 끄기는 사유 필수 · 감사 로그 · 일반 회원 403 · 유저 화면에 보임")
    void 베타_테스터_플래그() {
        Who admin = fx().admin();
        Who m = fx().member();
        String path = "/api/v1/admin/players/" + m.playerId() + "/beta-tester";
        assertThat(fx().call(admin, "PUT", path, Map.of("betaTester", true)).status()).isEqualTo(400);
        assertThat(fx().call(m, "PUT", path, Map.of("betaTester", true, "reason", "셀프")).status()).isEqualTo(403);
        assertThat(fx().call(admin, "PUT", path, Map.of("betaTester", true, "reason", "초대")).status()).isEqualTo(200);
        assertThat(fx().call(admin, "GET", "/api/v1/admin/players/" + m.playerId(), null).body().get("betaTester")).isEqualTo(true);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM admin_actions WHERE action = 'BETA_TESTER_SET' AND target_id = ?",
                Integer.class, m.playerId().toString())).isEqualTo(1);
    }
}
