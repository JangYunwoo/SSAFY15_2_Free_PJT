package com.ssafy.seoulisland.admin.ops;

import static org.assertj.core.api.Assertions.assertThat;

import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.AdminFixtures.Who;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 기능 스위치 API (9번 2-d): 목록 · 끄기 · 되돌리기 · 실제 차단 + 위조 요청 (F2 F6 F10, 실행자 끼우기, 재전송). */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class FeatureSwitchApiTest {

    private static final String BASE = "/api/v1/admin/feature-switches/";
    private static final JsonMapper JSON = JsonMapper.builder().build();

    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    FeatureSwitches switches;

    @AfterEach
    void cleanup() {
        jdbc.update("DELETE FROM feature_switches");
        switches.refresh();
    }

    private ApiClient api() {
        return new ApiClient(port);
    }

    private AdminFixtures fx() {
        return new AdminFixtures(api(), jdbc);
    }

    private static Map<String, Object> off(int version) {
        Map<String, Object> m = new HashMap<>();
        m.put("enabled", false);
        m.put("reason", "부하 점검");
        m.put("expectedVersion", version);
        return m;
    }

    private long audits(Who admin, String action) {
        return jdbc.queryForObject("SELECT count(*) FROM admin_actions WHERE admin_player_id = ? AND action = ?", Long.class,
                admin.playerId(), action);
    }

    private long rows() {
        return jdbc.queryForObject("SELECT count(*) FROM feature_switches", Long.class);
    }

    @Test
    @DisplayName("목록: 행이 없으면 9개 모두 기본값(켜짐) · version 0")
    void 목록() {
        Res res = fx().call(fx().admin(), "GET", "/api/v1/admin/feature-switches", null);
        assertThat(res.status()).isEqualTo(200);
        List<Object> list = res.list("switches");
        assertThat(list).hasSize(FeatureSwitch.values().length);
        @SuppressWarnings("unchecked")
        Map<String, Object> first = (Map<String, Object>) list.getFirst();
        assertThat(first).containsEntry("code", "ROOM_SOCCER").containsEntry("default", true).containsEntry("effective", true)
                .containsEntry("version", 0);
    }

    @Test
    @DisplayName("ROOM_SOCCER 끄기 → 새 축구방 503 FEATURE_DISABLED(안내문 그대로) · 감사 before/after · 되돌리면 풀림 · 두 번째 되돌리기 changed:false")
    void 끄고_되돌리기() {
        Who admin = fx().admin();
        Who member = fx().member();
        Map<String, Object> body = off(0);
        body.put("message", "축구장 점검 중이에요");
        Res set = fx().call(admin, "PUT", BASE + "ROOM_SOCCER", body);
        assertThat(set.status()).isEqualTo(200);
        assertThat(set.body()).containsEntry("enabled", false).containsEntry("effective", false).containsEntry("version", 1)
                .containsEntry("message", "축구장 점검 중이에요").containsEntry("updatedBy", admin.playerId().toString());

        Res blocked = fx().call(member, "POST", "/api/v1/soccer/rooms", Map.of("name", "막힌 방", "capacity", 2));
        assertThat(blocked.status()).isEqualTo(503);
        assertThat(blocked.code()).isEqualTo("FEATURE_DISABLED");
        assertThat(blocked.details()).containsEntry("code", "ROOM_SOCCER").containsEntry("message", "축구장 점검 중이에요");

        JsonNode payload = JSON.readTree(jdbc.queryForObject(
                "SELECT payload::text FROM admin_actions WHERE admin_player_id = ? AND action = 'FEATURE_SWITCH_SET'", String.class,
                admin.playerId()));
        assertThat(payload.path("before").path("enabled").asBoolean()).isTrue();
        assertThat(payload.path("after").path("enabled").asBoolean()).isFalse();
        assertThat(jdbc.queryForObject("SELECT target_id FROM admin_actions WHERE admin_player_id = ? AND action = 'FEATURE_SWITCH_SET'",
                String.class, admin.playerId())).isEqualTo("ROOM_SOCCER");

        Res reset = fx().call(admin, "DELETE", BASE + "ROOM_SOCCER", Map.of("reason", "점검 끝"));
        assertThat(reset.status()).isEqualTo(200);
        assertThat(reset.body()).containsEntry("changed", true).containsEntry("effective", true).containsEntry("version", 0);
        Res open = fx().call(member, "POST", "/api/v1/soccer/rooms", Map.of("name", "열린 방", "capacity", 2));
        assertThat(open.status()).isEqualTo(200);
        fx().call(member, "POST", "/api/v1/soccer/rooms/" + open.body().get("id") + "/leave", Map.of());

        Res again = fx().call(admin, "DELETE", BASE + "ROOM_SOCCER", Map.of("reason", "점검 끝"));
        assertThat(again.status()).isEqualTo(200);
        assertThat(again.body()).containsEntry("changed", false);
        assertThat(audits(admin, "FEATURE_SWITCH_RESET")).isEqualTo(1);
    }

    @Test
    @DisplayName("CASINO · MARKET_TRADE · GENERATION_SUBMIT 끄면 그 입구만 503, 조회는 그대로")
    void 다른_입구() {
        Who admin = fx().admin();
        Who member = fx().member();
        for (String code : List.of("CASINO", "MARKET_TRADE", "GENERATION_SUBMIT")) {
            assertThat(fx().call(admin, "PUT", BASE + code, off(0)).status()).isEqualTo(200);
        }
        Res slot = fx().call(member, "POST", "/api/v1/casino/slots/spins", Map.of(), "spin-" + UUID.randomUUID());
        assertThat(slot.status()).isEqualTo(503);
        assertThat(slot.code()).isEqualTo("FEATURE_DISABLED");
        assertThat(slot.details()).containsEntry("code", "CASINO");
        assertThat(fx().call(member, "GET", "/api/v1/casino/slots", null).status()).isNotEqualTo(503);

        Res market = fx().call(member, "POST", "/api/v1/market/listings",
                Map.of("designVersionId", UUID.randomUUID().toString(), "price", 100), "mkt-" + UUID.randomUUID());
        assertThat(market.status()).isEqualTo(503);
        assertThat(market.details()).containsEntry("code", "MARKET_TRADE");
        assertThat(fx().call(member, "GET", "/api/v1/market/listings", null).status()).isEqualTo(200);

        Res generation = fx().call(member, "POST", "/api/v1/generation-jobs",
                Map.of("inputs", List.of(Map.of("fileId", UUID.randomUUID().toString(), "viewRole", "FRONT"))), "gen-" + UUID.randomUUID());
        assertThat(generation.status()).isEqualTo(503);
        assertThat(generation.details()).containsEntry("code", "GENERATION_SUBMIT");
    }

    @Test
    @DisplayName("위조: 모르는 code · 지난/8일 뒤 만료 · enabled 문자열/숫자 · version 문자열 · 안내문 201자 · 사유 1자 · 키 없음 → 400, 쓰기 · 감사 0")
    void 위조_400() {
        Who admin = fx().admin();
        Res unknown = fx().call(admin, "PUT", BASE + "SUPER_SWITCH", off(0));
        assertThat(unknown.status()).isEqualTo(400);
        assertThat(unknown.details()).containsEntry("field", "code");
        assertThat(fx().call(admin, "DELETE", BASE + "SUPER_SWITCH", Map.of("reason", "되돌림")).status()).isEqualTo(400);

        Map<String, Object> past = off(0);
        past.put("expiresAt", Instant.now().minus(1, ChronoUnit.MINUTES).toString());
        Map<String, Object> far = off(0);
        far.put("expiresAt", Instant.now().plus(8, ChronoUnit.DAYS).toString());
        Map<String, Object> badDate = off(0);
        badDate.put("expiresAt", "내일");
        Map<String, Object> stringBool = off(0);
        stringBool.put("enabled", "false");
        Map<String, Object> numberBool = off(0);
        numberBool.put("enabled", 0);
        Map<String, Object> stringVersion = off(0);
        stringVersion.put("expectedVersion", "0");
        Map<String, Object> noVersion = off(0);
        noVersion.remove("expectedVersion");
        Map<String, Object> longMessage = off(0);
        longMessage.put("message", "가".repeat(201));
        Map<String, Object> shortReason = off(0);
        shortReason.put("reason", "ㅇ");
        for (Map<String, Object> bad : List.of(past, far, badDate, stringBool, numberBool, stringVersion, noVersion, longMessage, shortReason)) {
            Res res = fx().call(admin, "PUT", BASE + "MARKET_TRADE", bad);
            assertThat(res.status()).as(bad.toString()).isEqualTo(400);
        }
        assertThat(fx().call(admin, "PUT", BASE + "MARKET_TRADE", off(0), null).status()).as("Idempotency-Key 없음").isEqualTo(400);
        assertThat(rows()).isZero();
        assertThat(audits(admin, "FEATURE_SWITCH_SET")).isZero();
        assertThat(switches.isOn(FeatureSwitch.MARKET_TRADE)).isTrue();
    }

    @Test
    @DisplayName("만료 6일 뒤는 받는다 · 옛 expectedVersion 은 409 VERSION_CONFLICT (두 관리자 동시) · 지금 값 그대로")
    void 버전_충돌() {
        Who first = fx().admin();
        Who second = fx().admin();
        Map<String, Object> body = off(0);
        body.put("expiresAt", Instant.now().plus(6, ChronoUnit.DAYS).toString());
        assertThat(fx().call(first, "PUT", BASE + "ROOM_KART", body).status()).isEqualTo(200);

        Map<String, Object> stale = off(0);
        stale.put("enabled", true);
        Res conflict = fx().call(second, "PUT", BASE + "ROOM_KART", stale);
        assertThat(conflict.status()).isEqualTo(409);
        assertThat(conflict.code()).isEqualTo("VERSION_CONFLICT");
        assertThat(conflict.details()).containsEntry("currentVersion", 1);
        assertThat(audits(second, "FEATURE_SWITCH_SET")).isZero();
        assertThat(switches.isOn(FeatureSwitch.ROOM_KART)).isFalse();

        stale.put("expectedVersion", 1);
        assertThat(fx().call(second, "PUT", BASE + "ROOM_KART", stale).body()).containsEntry("version", 2).containsEntry("effective", true);
    }

    @Test
    @DisplayName("같은 키 재전송 → 처음 응답 그대로 · 한 번만 반영, 같은 키 다른 본문 → 409 IDEMPOTENCY_KEY_REUSED")
    void 재전송() {
        Who admin = fx().admin();
        String key = "fs-" + UUID.randomUUID();
        Res a = fx().call(admin, "PUT", BASE + "CASINO", off(0), key);
        Res b = fx().call(admin, "PUT", BASE + "CASINO", off(0), key);
        assertThat(a.status()).isEqualTo(200);
        assertThat(b.status()).isEqualTo(200);
        assertThat(b.body()).isEqualTo(a.body());
        assertThat(jdbc.queryForObject("SELECT version FROM feature_switches WHERE code = 'CASINO'", Integer.class)).isEqualTo(1);
        assertThat(audits(admin, "FEATURE_SWITCH_SET")).isEqualTo(1);

        Map<String, Object> other = off(0);
        other.put("message", "다른 안내");
        Res reused = fx().call(admin, "PUT", BASE + "CASINO", other, key);
        assertThat(reused.status()).isEqualTo(409);
        assertThat(reused.code()).isEqualTo("IDEMPOTENCY_KEY_REUSED");
    }

    @Test
    @DisplayName("본문에 실행자(actor · updatedBy · adminPlayerId)를 다른 관리자로 끼워도 무시, 기록 · 바꾼 사람 = 세션")
    void 실행자_위조() {
        Who admin = fx().admin();
        Who other = fx().admin();
        Map<String, Object> body = off(0);
        body.put("actor", other.playerId().toString());
        body.put("updatedBy", other.playerId().toString());
        body.put("adminPlayerId", other.playerId().toString());
        assertThat(fx().call(admin, "PUT", BASE + "ROOM_RACING", body).status()).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT updated_by FROM feature_switches WHERE code = 'ROOM_RACING'", UUID.class))
                .isEqualTo(admin.playerId());
        assertThat(audits(admin, "FEATURE_SWITCH_SET")).isEqualTo(1);
        assertThat(audits(other, "FEATURE_SWITCH_SET")).isZero();
    }

    @Test
    @DisplayName("일반 회원: 목록 · 바꾸기 · 되돌리기 403, 쓰기 0")
    void 회원_403() {
        Who member = fx().member();
        assertThat(fx().call(member, "GET", "/api/v1/admin/feature-switches", null).status()).isEqualTo(403);
        assertThat(fx().call(member, "PUT", BASE + "ROOM_SOCCER", off(0)).status()).isEqualTo(403);
        assertThat(fx().call(member, "DELETE", BASE + "ROOM_SOCCER", Map.of("reason", "되돌림")).status()).isEqualTo(403);
        assertThat(rows()).isZero();
    }
}
