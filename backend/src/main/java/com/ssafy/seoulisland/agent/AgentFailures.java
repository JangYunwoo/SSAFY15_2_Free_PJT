package com.ssafy.seoulisland.agent;

import java.util.Locale;
import java.util.Set;

/**
 * 행동 실패 분류와 복구 정책 (버전 {@value #VERSION}, docs/agents/core-contract.md "실패 분류").
 *
 * <p>실행기가 보내는 실패 코드(자유 형식에 가까운 {@code failureCode})를 고정된 실패 종류로 묶는다. 실행기 쪽 같은 표는
 * {@code agents/core/failures.mjs} 이고, {@code agents/test/core.test.mjs} 가 두 표가 같은지 검사한다.
 * 알 수 없는 코드는 {@link FailureClass#UNCLASSIFIED} 로 남겨 관리자 화면에서 보이게 한다 (빼거나 숨기지 않는다).
 *
 * <p>취소(관리자 중지 · 출퇴근 · 서버 종료 · 끼어들기 · 재시작 · 재계획)는 실패가 아니다. {@link #isCancelReason} 으로 구분한다.
 */
public final class AgentFailures {

    public static final String VERSION = "failure-v1";

    /** 같은 원인이 이만큼 이어지면 단순 재시도하지 않고 재계획 */
    public static final int REPLAN_STREAK = 3;
    /** 같은 원인이 이만큼 이어지면 관리자 주의 목록 */
    public static final int ATTENTION_STREAK = 5;

    public enum FailureClass {
        TRANSIENT_NETWORK, STALE_WORLD_STATE, INSUFFICIENT_FUNDS, CONTENT_LOCKED, PATH_NOT_FOUND, VENUE_FULL,
        AI_UNAVAILABLE, RATE_LIMITED, PERMANENT_INVALID, UNCLASSIFIED
    }

    public enum Recovery { RETRY, REPLAN, FALLBACK, ABANDON }

    /** 실패율에 섞지 않는 취소 이유 */
    static final Set<String> CANCEL_REASONS = Set.of("ADMIN_STOP", "DUTY_SHIFT", "SHUTDOWN", "RESTARTED", "PREEMPTED", "REPLANNED",
            "CANCELLED", "STOPPED", "LEASE_LOST");

    static final Set<String> TRANSIENT = Set.of("NETWORK", "TIMEOUT", "SERVER_ERROR", "EXCEPTION", "INCOMPLETE", "NO_RESULT",
            "TRANSIENT_NETWORK");
    static final Set<String> STALE = Set.of("CONFLICT", "STALE_WORLD_STATE", "STALE_STATE", "STALE_LEASE", "VERSION_CONFLICT");
    static final Set<String> FUNDS = Set.of("INSUFFICIENT_COIN", "INSUFFICIENT_FUNDS", "NOT_ENOUGH_COIN", "INSUFFICIENT_BALANCE");
    static final Set<String> LOCKED = Set.of("CONTENT_LOCKED", "LICENSE_REQUIRED", "NOT_UNLOCKED", "PREREQUISITE");
    static final Set<String> PATH = Set.of("TRAVEL_FAILED", "PATH_NOT_FOUND", "INVALID_TARGET", "NO_PATH", "UNREACHABLE");
    static final Set<String> FULL = Set.of("VENUE_FULL", "ROOM_FULL", "FULL", "NO_SEAT", "CAPACITY");
    static final Set<String> AI = Set.of("AI_UNAVAILABLE", "AI_OFFLINE", "AI_TIMEOUT", "RELAY_OFFLINE");
    static final Set<String> RATE = Set.of("RATE_LIMITED", "TOO_MANY_REQUESTS");
    static final Set<String> INVALID = Set.of("PERMANENT_INVALID", "PRECONDITION_FAILED", "NOT_AVAILABLE", "MISSING_ITEM",
            "ALREADY_OWNED", "ALREADY_DONE", "INVALID_REQUEST", "FORBIDDEN", "NOT_FOUND");

    private AgentFailures() {
    }

    public static boolean isCancelReason(String code) {
        return code != null && CANCEL_REASONS.contains(code.toUpperCase(Locale.ROOT));
    }

    /** 실패 코드 → 실패 종류. 정확히 맞는 표가 먼저, 그다음 접두 · 포함 규칙 (서버 오류 코드 변형 흡수) */
    public static FailureClass classify(String code) {
        if (code == null || code.isBlank()) return FailureClass.UNCLASSIFIED;
        String c = code.toUpperCase(Locale.ROOT);
        if (TRANSIENT.contains(c)) return FailureClass.TRANSIENT_NETWORK;
        if (RATE.contains(c)) return FailureClass.RATE_LIMITED;
        if (STALE.contains(c)) return FailureClass.STALE_WORLD_STATE;
        if (FUNDS.contains(c)) return FailureClass.INSUFFICIENT_FUNDS;
        if (LOCKED.contains(c)) return FailureClass.CONTENT_LOCKED;
        if (PATH.contains(c)) return FailureClass.PATH_NOT_FOUND;
        if (FULL.contains(c)) return FailureClass.VENUE_FULL;
        if (AI.contains(c)) return FailureClass.AI_UNAVAILABLE;
        if (INVALID.contains(c)) return FailureClass.PERMANENT_INVALID;
        if (c.contains("INSUFFICIENT") || c.contains("NOT_ENOUGH")) return FailureClass.INSUFFICIENT_FUNDS;
        if (c.contains("LOCKED")) return FailureClass.CONTENT_LOCKED;
        if (c.endsWith("_FULL")) return FailureClass.VENUE_FULL;
        if (c.startsWith("INVALID_") || c.startsWith("ALREADY_")) return FailureClass.PERMANENT_INVALID;
        return FailureClass.UNCLASSIFIED;
    }

    /**
     * 복구 정책. streak 는 같은 활동이 같은 실패 종류로 연달아 실패한 횟수(이번 포함).
     * 같은 원인 3번이면 단순 재시도 대신 재계획한다. 영구 오류는 바로 포기한다.
     */
    public static Recovery recover(FailureClass failure, int streak) {
        if (failure == FailureClass.PERMANENT_INVALID) return Recovery.ABANDON;
        if (streak >= REPLAN_STREAK) return Recovery.REPLAN;
        return switch (failure) {
            case TRANSIENT_NETWORK, RATE_LIMITED -> Recovery.RETRY;
            case PATH_NOT_FOUND, VENUE_FULL, AI_UNAVAILABLE -> Recovery.FALLBACK;
            default -> Recovery.REPLAN; // 오래된 상태 · 돈 부족 · 잠김 · 알 수 없음: 최신 상태로 다시 계획
        };
    }

    public static boolean needsAttention(int streak) {
        return streak >= ATTENTION_STREAK;
    }
}
