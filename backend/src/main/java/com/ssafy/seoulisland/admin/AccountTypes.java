package com.ssafy.seoulisland.admin;

import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * 계정 유형 (2026-11-07, 터미널 2). 값은 {@code accounts.account_type} 에 서버가 명시적으로 저장한다 — 닉네임 모양으로 추정하지 않는다.
 *
 * <ul>
 *   <li>REAL_USER 실제 유저 · AI_AGENT 에이전트 · GUEST_BOT 부하 시험 봇 · ADMIN 관리자 · TEST_ACCOUNT 성능 · 합성 시험 계정</li>
 *   <li>관리자 유저 목록의 기본 탭은 REAL_USER 만. AI 는 별도 탭 · 에이전트 운영 화면에서.</li>
 *   <li>실제 유저 행동 학습 표본은 {@link #LEARNING_SAMPLE} (REAL_USER 만) 을 쓴다.</li>
 * </ul>
 */
public final class AccountTypes {

    public static final String REAL_USER = "REAL_USER";
    public static final String AI_AGENT = "AI_AGENT";
    public static final String GUEST_BOT = "GUEST_BOT";
    public static final String ADMIN = "ADMIN";
    public static final String TEST_ACCOUNT = "TEST_ACCOUNT";
    public static final List<String> ALL = List.of(REAL_USER, AI_AGENT, GUEST_BOT, ADMIN, TEST_ACCOUNT);

    /** 실제 유저 행동 학습 표본에 넣는 계정 (에이전트 · 관리자 · 시험 계정 제외). {@code a} 는 accounts 별칭 */
    public static final String LEARNING_SAMPLE = "a.account_type = 'REAL_USER'";

    /** 목록 탭 → SQL 조건 */
    private static final Map<String, String> TAB = Map.of(
            REAL_USER, "a.account_type = 'REAL_USER'",
            AI_AGENT, "a.account_type = 'AI_AGENT'",
            ADMIN, "a.account_type = 'ADMIN'",
            "TEST", "a.account_type IN ('GUEST_BOT', 'TEST_ACCOUNT')",
            "ALL", "TRUE");

    private AccountTypes() {
    }

    /** 고른 탭 · 탭 조건 · 남은 상태 거르기 · 실험 탭 여부 */
    public record View(String type, String typeCondition, String filter, boolean experiment) {
    }

    /**
     * 목록 탭과 거르기. 옛 화면의 filter=admin · filter=experiment 는 탭으로 바꾼다.
     * 삭제(deleted) · 전체 기록(all) 은 탭을 따로 고르지 않았으면 모든 유형에서 찾는다.
     */
    public static View view(String type, String filter) {
        String f = filter == null ? "" : filter.strip().toLowerCase(Locale.ROOT);
        String t = type == null || type.isBlank() ? null : type.strip().toUpperCase(Locale.ROOT);
        if ("admin".equals(f)) { t = t == null ? ADMIN : t; f = ""; }
        if ("experiment".equals(f)) { t = t == null ? "TEST" : t; f = ""; }
        if (t == null) t = Map.of("deleted", "ALL", "all", "ALL").getOrDefault(f, REAL_USER);
        if (!TAB.containsKey(t)) t = REAL_USER;
        return new View(t, TAB.get(t), f, "TEST".equals(t));
    }
}
