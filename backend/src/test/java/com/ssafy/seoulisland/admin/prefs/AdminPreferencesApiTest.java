package com.ssafy.seoulisland.admin.prefs;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.AdminFixtures.Who;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

/** 관리자 개인 메뉴 설정 (작업지시 6번 내비게이션 개인화): 관리자별 저장 · 다시 읽기 · 모양 검사 · 초기화 · 감사 기록 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AdminPreferencesApiTest {

    private static final String PATH = "/api/v1/admin/me/preferences";

    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

    private AdminFixtures fx() {
        return new AdminFixtures(new ApiClient(port), jdbc);
    }

    @Test
    @SuppressWarnings("unchecked")
    @DisplayName("저장하면 그 관리자에게만 다시 읽히고, 모르는 칸은 버리고, 초기화하면 빈 설정 · 둘 다 감사 기록")
    void 저장_읽기_초기화() {
        Who a = fx().admin();
        Who b = fx().admin();
        assertThat(fx().call(a, "GET", PATH, null).body()).containsEntry("prefs", Map.of());

        Map<String, Object> prefs = Map.of("collapsed", true, "side", "right", "width", 240, "groupOrder", List.of("agents", "today", "agents"),
                "tabOrder", Map.of("agents", List.of("agent-list", "agents")), "pinned", List.of("agent-list"), "secret", "버려짐");
        Res saved = fx().call(a, "PUT", PATH, Map.of("prefs", prefs));
        assertThat(saved.status()).as(String.valueOf(saved.body())).isEqualTo(200);

        Map<String, Object> got = (Map<String, Object>) fx().call(a, "GET", PATH, null).body().get("prefs");
        assertThat(got).containsEntry("collapsed", true).containsEntry("side", "right").containsEntry("width", 240)
                .containsEntry("groupOrder", List.of("agents", "today")).containsEntry("pinned", List.of("agent-list")).doesNotContainKey("secret");
        assertThat((Map<String, Object>) got.get("tabOrder")).containsEntry("agents", List.of("agent-list", "agents"));
        assertThat(fx().call(b, "GET", PATH, null).body()).as("다른 관리자 설정은 따로").containsEntry("prefs", Map.of());

        assertThat(fx().call(a, "DELETE", PATH, null).status()).isEqualTo(200);
        assertThat(fx().call(a, "GET", PATH, null).body()).containsEntry("prefs", Map.of());
        assertThat(jdbc.queryForObject("SELECT count(*) FROM admin_actions WHERE admin_player_id=? AND action IN ('ADMIN_PREFS_SAVE','ADMIN_PREFS_RESET')",
                Long.class, a.playerId())).isEqualTo(2L);
    }

    @Test
    @DisplayName("모양이 틀리면 400 (너비 160~360 · 좌우 · 참거짓 · id 형식) · 관리자가 아니면 403")
    void 검사() {
        Who a = fx().admin();
        for (Map<String, Object> bad : List.<Map<String, Object>>of(Map.of("width", 100), Map.of("width", 400), Map.of("width", 200.5),
                Map.of("side", "top"), Map.of("collapsed", "yes"), Map.of("pinned", List.of("Bad Id")), Map.of("tabOrder", Map.of("x", "y")))) {
            Res r = fx().call(a, "PUT", PATH, Map.of("prefs", bad));
            assertThat(r.status()).as(bad.toString()).isEqualTo(400);
        }
        assertThat(fx().call(a, "PUT", PATH, Map.of()).status()).isEqualTo(400);
        Who member = fx().member();
        assertThat(fx().call(member, "GET", PATH, null).status()).isEqualTo(403);
        assertThat(fx().call(member, "PUT", PATH, Map.of("prefs", Map.of("collapsed", true))).status()).isEqualTo(403);
    }
}
