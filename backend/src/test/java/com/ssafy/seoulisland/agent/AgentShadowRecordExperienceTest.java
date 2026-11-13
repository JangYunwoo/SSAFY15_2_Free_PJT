package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.mvp.ApiProblem;

/** 판단 기록 experience 칸 (ai-citizen-experience-v1): 정해진 칸만 · 키 5개 · 차단 4개 · 형식이 틀린 값은 버림 · 원문 키는 400 */
class AgentShadowRecordExperienceTest {

    private static Map<String, Object> base() {
        Map<String, Object> m = new HashMap<>();
        m.put("v", AgentShadowRecord.VERSION);
        m.put("correlationId", "11111111-2222-4333-8444-000000000001");
        m.put("executedPolicy", "RULE");
        m.put("aiExecuted", false);
        m.put("rule", Map.of("pick", "fishing", "action", "WORK", "arguments", Map.of("activity", "fishing"), "source", "rule"));
        m.put("ai", Map.of("valid", false, "code", "NO_VALID_ACTION"));
        return m;
    }

    @Test
    @DisplayName("experience 칸: 보여 준 행동 키 · AI/RULE 수 · 끊긴 동안 결과 수 · 차단 활동만 남긴다")
    @SuppressWarnings("unchecked")
    void keepsOnlyKnownFields() {
        Map<String, Object> in = base();
        Map<String, Object> exp = new HashMap<>();
        exp.put("v", "ai-citizen-experience-v1");
        exp.put("source", "SERVER");
        exp.put("provided", 2);
        exp.put("ai", 1);
        exp.put("rule", 1);
        exp.put("whileDown", 1);
        exp.put("chars", 180);
        exp.put("actionKeys", List.of("AAAAAAAA-BBBB-4CCC-8DDD-000000000001", "not-a-key", "aaaaaaaa-bbbb-4ccc-8ddd-000000000002",
                "aaaaaaaa-bbbb-4ccc-8ddd-000000000003", "aaaaaaaa-bbbb-4ccc-8ddd-000000000004", "aaaaaaaa-bbbb-4ccc-8ddd-000000000005",
                "aaaaaaaa-bbbb-4ccc-8ddd-000000000006"));
        exp.put("blocked", List.of(Map.of("activity", "fishing", "code", "FISH_ROD_WORN", "until", "2026-11-12T09:25:00Z"),
                Map.of("activity", "Bad Activity", "code", "X")));
        exp.put("extra", "버림");
        in.put("experience", exp);
        Map<String, Object> out = (Map<String, Object>) AgentShadowRecord.sanitize(in).get("experience");
        assertThat(out).containsOnlyKeys("v", "source", "provided", "ai", "rule", "whileDown", "chars", "actionKeys", "blocked",
                "windowHours", "serverFinished", "serverReturned", "fetched", "relevant", "capped", "limitReached"); // 통계 칸은 없으면 null (기록 없음)
        assertThat(out).containsEntry("provided", 2L).containsEntry("whileDown", 1L).containsEntry("source", "SERVER");
        assertThat((List<String>) out.get("actionKeys")).hasSize(4).first().isEqualTo("aaaaaaaa-bbbb-4ccc-8ddd-000000000001");
        assertThat((List<Map<String, Object>>) out.get("blocked")).containsExactly(
                Map.of("activity", "fishing", "code", "FISH_ROD_WORN", "until", "2026-11-12T09:25:00Z"));
    }

    @Test
    @DisplayName("experience 가 없으면 칸이 없고 (예전 기록 그대로), 원문 · 프롬프트 키가 섞이면 400")
    void absentOrForbidden() {
        assertThat(AgentShadowRecord.sanitize(base())).doesNotContainKey("experience");
        Map<String, Object> in = base();
        in.put("experience", Map.of("v", "ai-citizen-experience-v1", "prompt", "숨은 글"));
        assertThatThrownBy(() -> AgentShadowRecord.sanitize(in)).isInstanceOf(ApiProblem.class);
    }
}
