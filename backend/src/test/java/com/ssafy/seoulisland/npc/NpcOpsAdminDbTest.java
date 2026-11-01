package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;

/** 6단계 관리자 운영: 권한 · CSRF · 사유 · 감사 기록 · kill switch · 신고 처리 · 운영 숫자 · 경고 (실제 PostgreSQL · 서블릿) */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "app.npc.enabled=true",
        "app.npc.llm-everyone=true", // 김싸피 · 몽실 등으로 LLM 흐름을 시험 (7단계 되돌리기 스위치)
        "app.npc.ollama-url=http://127.0.0.1:9",
        "app.npc.timeout=2s",
        "app.npc.chat-limit=1000",
        "app.npc-voice.url=http://127.0.0.1:9",
        "app.npc-voice.timeout=2s"})
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class NpcOpsAdminDbTest {

    @LocalServerPort
    int port;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    NpcChatService chat;

    @AfterEach
    void auto() {
        chat.control(NpcChatService.AUTO);
    }

    static Map<String, Object> say(String m) {
        return Map.of("message", m, "history", List.of());
    }

    @Test
    @DisplayName("일반 회원 · 손님은 운영 숫자 · 모드 바꾸기 · 신고 처리를 못 함 (403/401) · CSRF 없으면 403")
    void 권한() {
        ApiClient api = new ApiClient(port);
        AdminFixtures fx = new AdminFixtures(api, jdbc);
        AdminFixtures.Who member = fx.member(), admin = fx.admin();
        assertThat(fx.call(member, "GET", "/api/v1/admin/npc/ops", null).code()).isEqualTo("NOT_OWNER");
        assertThat(fx.call(member, "POST", "/api/v1/admin/npc/control", Map.of("mode", "off", "reason", "장난")).status()).isEqualTo(403);
        assertThat(api.send("GET", "/api/v1/admin/npc/ops", null, null).status()).isEqualTo(401);
        // 관리자라도 CSRF 토큰 없이 POST 는 막힘
        assertThat(api.send("POST", "/api/v1/admin/npc/control", Map.of("mode", "off", "reason", "점검"), admin.cookie()).status()).isEqualTo(403);
        assertThat(chat.control()).isEqualTo(NpcChatService.AUTO);
    }

    @Test
    @DisplayName("목소리 시험 (4번 작업 2단계): 회원 403 · 모르는 주민 404 · 80자 넘음 400 · 목소리 서비스가 꺼져 있으면 503")
    void 목소리_시험() {
        ApiClient api = new ApiClient(port);
        AdminFixtures fx = new AdminFixtures(api, jdbc);
        AdminFixtures.Who member = fx.member(), admin = fx.admin();
        String path = "/api/v1/admin/npc/voice-preview";
        assertThat(fx.call(member, "POST", path, Map.of("code", "seohyun")).status()).isEqualTo(403);
        assertThat(fx.call(admin, "POST", path, Map.of("code", "rangi")).code()).isEqualTo("NPC_NOT_FOUND");
        assertThat(fx.call(admin, "POST", path, Map.of("code", "seoa", "text", "가".repeat(81))).code()).isEqualTo("INVALID_MESSAGE");
        Res down = fx.call(admin, "POST", path, Map.of("code", "seohyun"));
        assertThat(down.status()).isEqualTo(503);
        assertThat(down.code()).isEqualTo("NPC_VOICE_UNAVAILABLE");
    }

    @Test
    @DisplayName("kill switch: off → 대화 503 NPC_DISABLED (부탁 · 계획표는 그대로) · notes → 노트 · auto 복귀 · 사유 없으면 400 · 감사 기록")
    void 운영_모드() {
        ApiClient api = new ApiClient(port);
        AdminFixtures fx = new AdminFixtures(api, jdbc);
        AdminFixtures.Who admin = fx.admin(), member = fx.member();

        assertThat(fx.call(admin, "POST", "/api/v1/admin/npc/control", Map.of("mode", "off", "reason", " ")).code()).isEqualTo("INVALID_REQUEST");
        assertThat(fx.call(admin, "POST", "/api/v1/admin/npc/control", Map.of("mode", "fly", "reason", "점검")).code()).isEqualTo("INVALID_NPC_CONTROL");

        Res off = fx.call(admin, "POST", "/api/v1/admin/npc/control", Map.of("mode", "off", "reason", "부적절한 대사 점검"));
        assertThat(off.status()).isEqualTo(200);
        assertThat(off.body()).containsEntry("control", "off");
        assertThat(api.send("POST", "/api/v1/npcs/rangi/chat", say("안녕"), member.cookie()).code()).isEqualTo("NPC_DISABLED");
        assertThat(api.send("POST", "/api/v1/npcs/rangi/request", null, member.cookie()).status()).isEqualTo(200);
        assertThat(api.send("GET", "/api/v1/npcs/plan", null, null).status()).isEqualTo(200);
        Res ops = fx.call(admin, "GET", "/api/v1/admin/npc/ops", null);
        assertThat(ops.list("alerts")).anySatisfy(a -> assertThat(((Map<?, ?>) a).get("code")).isEqualTo("NPC_OFF"));

        fx.call(admin, "POST", "/api/v1/admin/npc/control", Map.of("mode", "notes", "reason", "GPU 점검"));
        Res notes = api.send("POST", "/api/v1/npcs/rangi/chat", say("안녕"), member.cookie());
        assertThat(notes.body()).containsEntry("mode", "rest");
        assertThat(api.send("GET", "/api/v1/npcs/rangi/mode", null, member.cookie()).body()).containsEntry("mode", "rest");

        assertThat(fx.call(admin, "POST", "/api/v1/admin/npc/control", Map.of("mode", "auto", "reason", "점검 끝")).body()).containsEntry("control", "auto");
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT action, reason, payload::text AS payload FROM admin_actions WHERE admin_player_id = ? ORDER BY created_at", admin.playerId());
        assertThat(rows).extracting(r -> r.get("action")).containsExactly("NPC_CONTROL", "NPC_CONTROL", "NPC_CONTROL");
        assertThat(rows.get(0)).containsEntry("reason", "부적절한 대사 점검");
        assertThat(String.valueOf(rows.get(0).get("payload"))).contains("\"to\": \"off\"").contains("\"from\": \"auto\"");
    }

    @Test
    @DisplayName("신고: 미처리 거르기 · 처리(fixed) · 다시 처리 409 · 감사 기록 · 운영 숫자에 주민별 신고 수 · 중복 보상 0")
    @SuppressWarnings("unchecked")
    void 신고_처리와_운영_숫자() {
        ApiClient api = new ApiClient(port);
        AdminFixtures fx = new AdminFixtures(api, jdbc);
        AdminFixtures.Who admin = fx.admin(), member = fx.member();
        api.send("POST", "/api/v1/npcs/kart/report", Map.of("speech", "이상한 대사", "mode", "talk", "reason", "세계관 깨짐"), member.cookie());
        api.send("POST", "/api/v1/npcs/kart/chat", say("안녕"), member.cookie()); // Ollama 꺼짐 → 노트 (llm_fail)

        Res open = fx.call(admin, "GET", "/api/v1/admin/npc/reports?npc=kart&handled=false", null);
        List<Map<String, Object>> list = (List<Map<String, Object>>) (Object) open.list("reports");
        assertThat(list).isNotEmpty().allSatisfy(r -> assertThat(r).containsEntry("npc", "kart").containsEntry("handledAt", null));
        String id = String.valueOf(list.get(0).get("id"));

        assertThat(fx.call(admin, "POST", "/api/v1/admin/npc/reports/" + id + "/resolve", Map.of("resolution", "maybe", "reason", "x")).code())
                .isEqualTo("INVALID_RESOLUTION");
        assertThat(fx.call(admin, "POST", "/api/v1/admin/npc/reports/" + id + "/resolve", Map.of("resolution", "fixed", "reason", "노트 고침")).body())
                .containsEntry("ok", true);
        // 이미 처리한 신고 (9번 2-c): 200 changed:false + 그때 결과, 감사 다시 안 씀
        assertThat(fx.call(admin, "POST", "/api/v1/admin/npc/reports/" + id + "/resolve", Map.of("resolution", "fixed", "reason", "또 처리")).body())
                .containsEntry("changed", false).containsEntry("resolution", "fixed");
        Res done = fx.call(admin, "GET", "/api/v1/admin/npc/reports?npc=kart&handled=true", null);
        assertThat((List<Map<String, Object>>) (Object) done.list("reports")).anySatisfy(r -> assertThat(r).containsEntry("resolution", "fixed"));
        assertThat(jdbc.queryForObject("SELECT count(*) FROM admin_actions WHERE action = 'NPC_REPORT_RESOLVE' AND target_id = ?", Long.class, id))
                .isEqualTo(1L);

        Res ops = fx.call(admin, "GET", "/api/v1/admin/npc/ops?npc=kart&hours=1", null);
        assertThat(ops.status()).isEqualTo(200);
        assertThat(ops.body()).containsEntry("duplicateRewards", 0);
        assertThat((Map<String, Object>) ops.body().get("reports")).containsKey("kart");
        Map<String, Object> total = (Map<String, Object>) ((Map<String, Object>) ops.body().get("ops")).get("total");
        assertThat(((Number) total.get("notes")).longValue()).isPositive();
        assertThat((Map<String, Object>) total.get("llmFallback")).containsKey("llm_error");
        Map<String, Object> status = (Map<String, Object>) ops.body().get("status");
        assertThat(status).containsKeys("control", "breaker", "breakerDetail", "model");
        assertThat(ops.body().toString()).as("운영 화면에 시스템 프롬프트를 보내지 않음").doesNotContain("대화 규칙").doesNotContain("동글스울 이야기");
    }
}
