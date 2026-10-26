package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 6단계 운영 숫자 · 경고 기준 (서버 메모리 집계) */
class NpcOpsStatsTest {

    @Test
    @DisplayName("ops: 모드별 수 · 성공 · 실패율 · p50/p95 · fallback(LLM 대신 노트 + 노트 못 찾음) · 주민 · 모드 거르기 · 실패 코드")
    @SuppressWarnings("unchecked")
    void 숫자() {
        NpcBreakerTest.MutableClock clock = new NpcBreakerTest.MutableClock();
        NpcStats s = new NpcStats(clock);
        UUID p = UUID.randomUUID();
        for (int i = 1; i <= 20; i++) {
            s.turn(p, "rangi", "llm", i * 100L); // 100 … 2000ms
        }
        for (int i = 0; i < 5; i++) {
            s.turn(p, "fish", "notes", 10);
            s.llmFail("fish", "timeout");
        }
        s.turn(p, "fish", "error", 5);
        s.error("fish", "INTERNAL");
        s.turn(p, "fish", "act", 3); // 버튼은 대화 숫자에 안 들어감

        Map<String, Object> all = s.ops(null, null, Duration.ofHours(24));
        Map<String, Object> t = (Map<String, Object>) all.get("total");
        assertThat(t).containsEntry("turns", 26L).containsEntry("llm", 20L).containsEntry("notes", 5L).containsEntry("errors", 1L)
                .containsEntry("fallback", 5L).containsEntry("timeouts", 5L);
        assertThat(((Number) t.get("failRate")).doubleValue()).isEqualTo(0.038);
        assertThat(((Number) t.get("llmP50")).longValue()).isEqualTo(1000);
        assertThat(((Number) t.get("llmP95")).longValue()).isEqualTo(1900);
        assertThat((Map<String, Object>) all.get("errorCodes")).containsEntry("INTERNAL", 1L);
        assertThat((Map<String, Object>) all.get("npcs")).containsKeys("rangi", "fish");

        Map<String, Object> fish = s.ops("fish", "fallback", Duration.ofHours(1));
        assertThat((Map<String, Object>) fish.get("total")).containsEntry("turns", 6L).containsEntry("llm", 0L);
        assertThat((Map<String, Object>) fish.get("filtered")).containsEntry("turns", 5L);

        clock.now = clock.now.plus(Duration.ofHours(2));
        assertThat((Map<String, Object>) s.ops(null, null, Duration.ofHours(1)).get("total")).containsEntry("turns", 0L);
    }

    @Test
    @DisplayName("경고: 실패율 > 5% · p95 > 5초 · fallback 급증 · 릴레이 없음 · 차단기 열림 · 줄 꽉 참 · 중복 보상 · 신고 급증 · 꺼짐 (말이 적으면 비율 경고 안 냄)")
    void 경고() {
        NpcBreakerTest.MutableClock clock = new NpcBreakerTest.MutableClock();
        NpcStats s = new NpcStats(clock);
        UUID p = UUID.randomUUID();
        for (int i = 0; i < 18; i++) {
            s.turn(p, "rangi", "llm", 6000);
        }
        for (int i = 0; i < 12; i++) {
            s.turn(p, "rangi", "notes", 10);
            s.llmFail("rangi", "llm_error");
        }
        s.turn(p, "rangi", "error", 5);
        s.turn(p, "rangi", "error", 5);
        Map<String, Object> ops = s.ops(null, null, Duration.ofHours(24));
        Map<String, Object> status = Map.of("control", "auto", "breaker", NpcBreaker.OPEN, "relayMode", true, "relayCount", 0, "queue", 30);
        List<String> codes = NpcAdminController.alerts(ops, status, 6, 1).stream().map(a -> String.valueOf(a.get("code"))).toList();
        assertThat(codes).contains("DUPLICATE_REWARD", "RELAY_OFFLINE", "LLM_BREAKER_OPEN", "QUEUE_FULL", "FAIL_RATE", "SLOW_P95", "REPORT_SURGE");

        NpcStats quiet = new NpcStats(clock);
        quiet.turn(p, "rangi", "error", 5);
        List<String> few = NpcAdminController.alerts(quiet.ops(null, null, Duration.ofHours(24)),
                Map.of("control", "off", "breaker", NpcBreaker.CLOSED, "relayMode", false), 0, 0).stream().map(a -> String.valueOf(a.get("code"))).toList();
        assertThat(few).containsExactly("NPC_OFF");
        assertThat(Instant.now()).isNotNull();
    }
}
