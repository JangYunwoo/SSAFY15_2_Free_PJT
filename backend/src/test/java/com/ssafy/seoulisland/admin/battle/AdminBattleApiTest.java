package com.ssafy.seoulisland.admin.battle;

import static org.assertj.core.api.Assertions.assertThat;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.AdminFixtures.Who;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;
import com.ssafy.seoulisland.survival.BattleService;
import java.util.HashMap;
import java.util.List;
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
import tools.jackson.databind.json.JsonMapper;

/**
 * 관리자 배틀 API (5번 추가할 일 A-2 · A-5 · 5장): 통합 모드(같은 프로세스 arena)에서 목록 · 상세 · 강제 종료 +
 * 위조 요청 (일반 회원 403 · 비로그인 401 · 사유 위반 400 · 없는 방 404 · body 의 adminPlayerId 무시 · 두 번 → 한 번).
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AdminBattleApiTest {

    private static final String BASE = "/api/v1/admin/battle/matches";
    private static final JsonMapper JSON = JsonMapper.builder().build();

    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    BattleService battles;

    private AdminFixtures fx() {
        return new AdminFixtures(new ApiClient(port), jdbc);
    }

    /** 회원 한 명이 연 커스텀 대기실 id */
    private UUID room(Who host) {
        Object view = battles.create(new PlayerPrincipal(host.accountId(), host.playerId(), "host"), null, "관리자 시험 방", "private");
        return UUID.fromString(JSON.valueToTree(view).path("id").asString());
    }

    private long audits(UUID room) {
        return jdbc.queryForObject("SELECT count(*) FROM admin_actions WHERE action = 'BATTLE_FORCE_END' AND target_id = ?", Long.class,
                room.toString());
    }

    private static Map<String, Object> reason(String value) {
        Map<String, Object> m = new HashMap<>();
        m.put("reason", value);
        return m;
    }

    @Test
    @DisplayName("일반 회원 403 NOT_OWNER · 비로그인 401 (목록 · 상세 · 강제 종료), 방은 그대로")
    void 권한() {
        Who member = fx().member();
        UUID id = room(member);
        for (String[] r : List.of(new String[]{"GET", BASE}, new String[]{"GET", BASE + "/" + id}, new String[]{"POST", BASE + "/" + id + "/end"})) {
            Res res = fx().call(member, r[0], r[1], reason("회원이 끝내기"));
            assertThat(res.status()).as("%s %s", r[0], r[1]).isEqualTo(403);
            assertThat(res.code()).isEqualTo("NOT_OWNER");
        }
        assertThat(new ApiClient(port).send("GET", BASE, null, null).status()).isEqualTo(401);
        assertThat(audits(id)).isZero();
        Res detail = fx().call(fx().admin(), "GET", BASE + "/" + id, null);
        assertThat(detail.body()).containsEntry("phase", "waiting");
    }

    @Test
    @DisplayName("목록 · 상세: 이 프로세스 노드 + 방 정보, 참가 코드 · 그림은 없음")
    @SuppressWarnings("unchecked")
    void 목록_상세() throws Exception {
        Who admin = fx().admin();
        Who host = fx().member();
        UUID id = room(host);
        Res list = fx().call(admin, "GET", BASE, null);
        assertThat(list.status()).isEqualTo(200);
        assertThat(list.list("nodes")).anySatisfy(n -> assertThat((Map<Object, Object>) n).containsEntry("url", "self").containsEntry("ok", true));
        assertThat(list.list("items")).anySatisfy(i -> assertThat((Map<Object, Object>) i).containsEntry("id", id.toString()).containsEntry("visibility", "private"));
        Res detail = fx().call(admin, "GET", BASE + "/" + id, null);
        assertThat(detail.status()).isEqualTo(200);
        assertThat(detail.list("players")).singleElement().satisfies(p -> assertThat((Map<Object, Object>) p).containsEntry("playerId", host.playerId().toString()));
        String raw = JSON.writeValueAsString(List.of(list.body(), detail.body()));
        assertThat(raw).doesNotContain("joinCode").doesNotContain("\"art\"").doesNotContain("\"look\"");
    }

    @Test
    @DisplayName("사유 없음 · 공백 · 201자 · 제어 문자 · 문자열 아님 → 400 ADMIN_REASON_REQUIRED, UUID 아님 → 400, 없는 방 → 404 (감사 0)")
    void 잘못된_요청() {
        Who admin = fx().admin();
        UUID id = room(fx().member());
        String path = BASE + "/" + id + "/end";
        List<Object> bad = List.of(Map.of(), reason(""), reason("   "), reason("가".repeat(201)), reason("줄\n바꿈 사유"), reason("벨\u0007"),
                Map.of("reason", 12345));
        for (Object body : bad) {
            Res res = fx().call(admin, "POST", path, body);
            assertThat(res.status()).as(String.valueOf(body)).isEqualTo(400);
            assertThat(res.code()).isEqualTo("ADMIN_REASON_REQUIRED");
        }
        Res noBody = fx().call(admin, "POST", path, null);
        assertThat(noBody.status()).isEqualTo(400);
        assertThat(fx().call(admin, "POST", BASE + "/not-a-uuid/end", reason("정상 사유")).status()).isEqualTo(400);
        assertThat(fx().call(admin, "GET", BASE + "/not-a-uuid", null).status()).isEqualTo(400);
        Res missing = fx().call(admin, "POST", BASE + "/" + UUID.randomUUID() + "/end", reason("정상 사유"));
        assertThat(missing.status()).isEqualTo(404);
        assertThat(missing.code()).isEqualTo("BATTLE_ROOM_NOT_FOUND");
        assertThat(fx().call(admin, "GET", BASE + "/" + UUID.randomUUID(), null).status()).isEqualTo(404);
        assertThat(audits(id)).isZero();
        assertThat(fx().call(admin, "GET", BASE + "/" + id, null).body()).containsEntry("phase", "waiting");
    }

    @Test
    @DisplayName("강제 종료: body 의 adminPlayerId · phase 위조는 무시 → 감사 로그는 세션 관리자 · 요청 id · 사유, 두 번 눌러도 한 줄 · 같은 auditId")
    void 강제_종료_위조_무시_한_번만() {
        Who admin = fx().admin();
        Who other = fx().admin();
        Who host = fx().member();
        UUID id = room(host);
        Map<String, Object> forged = reason("  운영 점검으로 종료  ");
        forged.put("adminPlayerId", other.playerId().toString());
        forged.put("matchId", UUID.randomUUID().toString());
        forged.put("phase", "playing");
        Res first = fx().call(admin, "POST", BASE + "/" + id + "/end", forged);
        assertThat(first.status()).isEqualTo(200);
        assertThat(first.body()).containsEntry("ended", true).containsEntry("alreadyEnded", false).containsEntry("phaseBefore", "waiting")
                .containsEntry("auditSaved", true);
        String auditId = String.valueOf(first.body().get("auditId"));

        Map<String, Object> row = jdbc.queryForMap(
                "SELECT id::text AS id, admin_player_id, reason, target_type, request_id FROM admin_actions WHERE action = 'BATTLE_FORCE_END' AND target_id = ?",
                id.toString());
        assertThat(row).containsEntry("id", auditId).containsEntry("admin_player_id", admin.playerId()).containsEntry("reason", "운영 점검으로 종료")
                .containsEntry("target_type", "battle_match");
        assertThat(row.get("request_id")).isNotNull();
        assertThat(battles.mine(host.playerId())).as("membership 비움 → 바로 다시 매칭 가능").isNull();

        Res again = fx().call(admin, "POST", BASE + "/" + id + "/end", reason("한 번 더 누름"));
        if (again.status() == 200) {
            assertThat(again.body()).containsEntry("alreadyEnded", true).containsEntry("auditId", auditId);
        } else {
            // 저장이 끝나 방이 이미 정리됐으면 404 (어느 쪽이든 새로 끝내지 않는다)
            assertThat(again.status()).isEqualTo(404);
        }
        assertThat(audits(id)).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM admin_actions WHERE admin_player_id = ? AND action = 'BATTLE_FORCE_END'", Long.class,
                other.playerId())).isZero();
    }
}
