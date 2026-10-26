package com.ssafy.seoulisland.npc;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * LLM 회로 차단기 (NPC 운영 베타 5단계): 대답이 {@value #THRESHOLD}번 잇달아 실패하면 {@link #OPEN_FOR} 동안 LLM 을 부르지 않고
 * 바로 쉬는 모드(노트)로 대답한다 — 노트북 · Ollama · 릴레이가 꺼졌을 때 말마다 시간 초과({@code NPC_TIMEOUT})를 기다리지 않게.
 * 시간이 지나면 말 하나만 시험으로 LLM 에 보내고(반열림), 성공하면 닫고(자동 복귀) 실패하면 다시 연다.
 * 서버 메모리에만 둔다 (다시 켜면 닫힌 상태).
 */
final class NpcBreaker {

    static final int THRESHOLD = 3;
    static final Duration OPEN_FOR = Duration.ofSeconds(30);
    /** 시험 말이 이만큼 지나도 결과가 없으면(요청이 중간에 끊김) 다른 말로 다시 시험한다 */
    static final Duration PROBE_FOR = Duration.ofSeconds(60);
    static final String CLOSED = "closed", OPEN = "open", HALF_OPEN = "half_open";

    private final Clock clock;
    private int failures;
    private Instant openUntil;
    private Instant probing;
    private Instant lastOk;
    private Instant lastFail;
    private String lastReason;
    private long opened;

    NpcBreaker(Clock clock) {
        this.clock = clock;
    }

    /** 이번 말을 LLM 에 보내도 되나 (반열림이면 한 말만 시험으로 통과) */
    synchronized boolean allow() {
        Instant now = clock.instant();
        if (openUntil == null) {
            return true;
        }
        if (now.isBefore(openUntil)) {
            return false;
        }
        if (probing != null && now.isBefore(probing.plus(PROBE_FOR))) {
            return false;
        }
        probing = now;
        return true;
    }

    /** 화면이 미리 묻는 모드 (자리를 안 잡듯 시험 말도 쓰지 않는다) */
    synchronized boolean wouldAllow() {
        return openUntil == null || !clock.instant().isBefore(openUntil);
    }

    synchronized void success() {
        failures = 0;
        openUntil = null;
        probing = null;
        lastOk = clock.instant();
    }

    /** reason: llm_error(연결 · 시간 초과) · format(형식 · 글자) — 운영 화면 표시용 */
    synchronized void failure(String reason) {
        Instant now = clock.instant();
        probing = null;
        failures++;
        lastFail = now;
        lastReason = reason;
        if (failures >= THRESHOLD) {
            if (openUntil == null || !now.isBefore(openUntil)) {
                opened++;
            }
            openUntil = now.plus(OPEN_FOR);
        }
    }

    synchronized String state() {
        if (openUntil == null) {
            return CLOSED;
        }
        return clock.instant().isBefore(openUntil) ? OPEN : HALF_OPEN;
    }

    /** 관리자 운영 화면 (GET /api/v1/admin/npc/relays) */
    synchronized Map<String, Object> snapshot() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("state", state());
        m.put("failures", failures);
        m.put("openUntil", openUntil == null ? null : openUntil.toString());
        m.put("opened", opened);
        m.put("lastOkAt", lastOk == null ? null : lastOk.toString());
        m.put("lastFailAt", lastFail == null ? null : lastFail.toString());
        m.put("lastReason", lastReason);
        return m;
    }
}
