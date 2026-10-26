package com.ssafy.seoulisland.npc;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Deque;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.UUID;

/**
 * 운영 숫자 (설계 14-2 11단계 R7 · 13장): 최근 24시간을 서버 메모리에만 모은다 (다시 켜면 0 부터). {@code npc.turn} 로그 한 줄과 같은 값을 같이 센다.
 * <ul>
 *   <li>모드 비율: 말 한 번이 대화 모드(llm) · 쉬는 모드(notes) 중 어디로 갔나</li>
 *   <li>fallback 비율: 쉬는 모드 대답 중 노트를 못 찾아 fallback 노트로 대답한 비율 (노트를 어디에 더 쓸지)</li>
 *   <li>거절률 (조건별): 같이 하기 버튼(같이 가자 · 따라와 · 같이 놀자)을 누른 것 중 거절된 비율 · 거절 노트(까닭)별</li>
 *   <li>대화당 말 수: 같은 회원 · 같은 주민 말 사이가 {@link #CONVERSATION_GAP} 넘게 비면 새 대화</li>
 *   <li>평균 지연: 모드마다 (서버가 대답을 만든 시간)</li>
 * </ul>
 * 건수가 {@link #MAX_EVENTS} 를 넘으면 오래된 것부터 버린다 (메모리 상한)
 */
final class NpcStats {

    static final Duration WINDOW = Duration.ofHours(24);
    static final Duration CONVERSATION_GAP = Duration.ofMinutes(10);
    static final int MAX_EVENTS = 200_000;
    static final String TURN = "turn", FALLBACK = "fallback", ACT = "act", LLM_FAIL = "llm_fail", ERROR = "error";
    /** 대화 API 한 번의 모드 (npc.turn mode): 대화 모드 · 쉬는 모드 · 오류 · 말 수 제한 */
    static final List<String> CHAT_MODES = List.of("llm", "notes", "error", "limited");

    /** 일 하나. kind: turn(말 · 버튼 한 번, key = npc.turn 의 mode) · fallback(쉬는 모드 fallback) · act(같이 하기 버튼, key = ok 또는 거절 노트) */
    record Event(Instant at, String kind, String npc, String key, long ms, UUID player) {
    }

    private final Clock clock;
    private final Deque<Event> events = new ArrayDeque<>();

    NpcStats(Clock clock) {
        this.clock = clock;
    }

    /** 말 · 버튼 한 번 (npc.turn 로그와 같은 mode · ms). 회원 id 는 대화 묶음에만 쓰고 밖으로 내보내지 않는다 */
    void turn(UUID player, String npc, String mode, long ms) {
        add(new Event(clock.instant(), TURN, npc, mode, ms, player));
    }

    /** 쉬는 모드 대답이 fallback 노트였음 */
    void fallback(String npc) {
        add(new Event(clock.instant(), FALLBACK, npc, "", 0, null));
    }

    /**
     * 대화 모드인데 LLM 이 대답을 못 해서 노트로 대신함 (5단계). reason: llm_error(연결 · 시간 초과) · format(형식 · 글자 · 금칙어) ·
     * breaker(회로 차단기가 열려 LLM 을 안 부름)
     */
    void llmFail(String npc, String reason) {
        add(new Event(clock.instant(), LLM_FAIL, npc, reason, 0, null));
    }

    /** 대화 · 버튼 API 가 오류로 끝남 (6단계 실패 코드 필터): code 는 ApiProblem 코드 (INTERNAL 등) */
    void error(String npc, String code) {
        add(new Event(clock.instant(), ERROR, npc, code == null ? "INTERNAL" : code, 0, null));
    }

    /** 같이 하기 버튼 한 번: refusal 이 null 이면 수락, 아니면 거절 노트 (refuse.sleepy · refuse.resting …) */
    void act(String npc, String action, String refusal) {
        add(new Event(clock.instant(), ACT, npc, refusal == null ? "ok" : refusal, 0, null));
    }

    private synchronized void add(Event e) {
        events.addLast(e);
        Instant cut = e.at().minus(WINDOW);
        while (!events.isEmpty() && (events.size() > MAX_EVENTS || events.peekFirst().at().isBefore(cut))) {
            events.removeFirst();
        }
    }

    private synchronized List<Event> recent(Instant now) {
        Instant cut = now.minus(WINDOW);
        return events.stream().filter(e -> !e.at().isBefore(cut)).toList();
    }

    /** 관리자 화면 표 (GET /api/v1/admin/npc/stats) */
    Map<String, Object> snapshot() {
        Instant now = clock.instant();
        List<Event> all = recent(now);
        List<Event> turns = all.stream().filter(e -> TURN.equals(e.kind())).toList();
        List<Event> chats = turns.stream().filter(e -> "llm".equals(e.key()) || "notes".equals(e.key())).toList();
        long llm = chats.stream().filter(e -> "llm".equals(e.key())).count(), notes = chats.size() - llm;
        long fallbacks = all.stream().filter(e -> FALLBACK.equals(e.kind())).count();
        List<Event> acts = all.stream().filter(e -> ACT.equals(e.kind())).toList();
        long refused = acts.stream().filter(e -> !"ok".equals(e.key())).count();

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("since", now.minus(WINDOW).toString());
        out.put("now", now.toString());
        out.put("turns", chats.size());
        out.put("mode", Map.of("talk", llm, "rest", notes, "talkRatio", ratio(llm, chats.size())));
        out.put("fallback", Map.of("rest", notes, "fallback", fallbacks, "ratio", ratio(fallbacks, notes)));
        Map<String, Long> llmFails = new TreeMap<>();
        all.stream().filter(e -> LLM_FAIL.equals(e.kind())).forEach(e -> llmFails.merge(e.key(), 1L, Long::sum));
        out.put("llmFallback", llmFails);

        Map<String, Long> byNote = new TreeMap<>();
        acts.stream().filter(e -> !"ok".equals(e.key())).forEach(e -> byNote.merge(e.key(), 1L, Long::sum));
        List<Map<String, Object>> conditions = new ArrayList<>();
        byNote.entrySet().stream().sorted(Map.Entry.<String, Long>comparingByValue().reversed())
                .forEach(e -> conditions.add(Map.of("note", e.getKey(), "count", e.getValue(), "rate", ratio(e.getValue(), acts.size()))));
        out.put("refusals", Map.of("presses", acts.size(), "refused", refused, "rate", ratio(refused, acts.size()), "byCondition", conditions));

        // 대화당 말 수: (회원, 주민)마다 시간순으로 말 사이가 CONVERSATION_GAP 넘게 비면 새 대화
        Map<String, Instant> last = new HashMap<>();
        Map<String, Integer> open = new HashMap<>();
        List<Integer> sizes = new ArrayList<>();
        chats.stream().filter(e -> e.player() != null).sorted(Comparator.comparing(Event::at)).forEach(e -> {
            String k = e.player() + ":" + e.npc();
            Instant prev = last.put(k, e.at());
            if (prev != null && Duration.between(prev, e.at()).compareTo(CONVERSATION_GAP) > 0) {
                sizes.add(open.remove(k));
            }
            open.merge(k, 1, Integer::sum);
        });
        sizes.addAll(open.values());
        out.put("conversations", Map.of("count", sizes.size(),
                "avgTurns", sizes.isEmpty() ? 0.0 : round(sizes.stream().mapToInt(Integer::intValue).average().orElse(0))));

        Map<String, Object> latency = new LinkedHashMap<>();
        turns.stream().map(Event::key).distinct().sorted().forEach(mode -> {
            List<Event> of = turns.stream().filter(e -> mode.equals(e.key())).toList();
            latency.put(mode, Map.of("count", of.size(), "avgMs", round(of.stream().mapToLong(Event::ms).average().orElse(0))));
        });
        out.put("latency", latency);
        Map<String, Long> npcs = new TreeMap<>();
        chats.forEach(e -> npcs.merge(e.npc(), 1L, Long::sum));
        out.put("npcs", npcs);
        return out;
    }

    /**
     * 운영 화면 숫자 (6단계, GET /api/v1/admin/npc/ops). window 안의 대화 API 만 센다 (버튼 · 부탁은 빼고).
     * npc · mode(llm · notes · fallback · error)로 거를 수 있다. 첫 답변 = 전체 응답 (대화 API 는 스트리밍이 없다)
     */
    Map<String, Object> ops(String npc, String mode, Duration window) {
        Instant now = clock.instant();
        Instant cut = now.minus(window);
        List<Event> all = recent(now).stream().filter(e -> !e.at().isBefore(cut)).filter(e -> npc == null || npc.equals(e.npc())).toList();
        List<Event> chats = all.stream().filter(e -> TURN.equals(e.kind()) && CHAT_MODES.contains(e.key())).toList();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("since", cut.toString());
        out.put("now", now.toString());
        out.put("npc", npc);
        out.put("mode", mode);
        Map<String, Object> total = numbers(chats, all);
        out.put("total", total);
        if (mode != null) {
            out.put("filtered", numbers(chats.stream().filter(e -> mode.equals(e.key())
                    || ("fallback".equals(mode) && "notes".equals(e.key()))).toList(), all));
        }
        Map<String, Object> per = new TreeMap<>();
        chats.stream().map(Event::npc).distinct().forEach(code -> per.put(code, numbers(
                chats.stream().filter(e -> code.equals(e.npc())).toList(), all.stream().filter(e -> code.equals(e.npc())).toList())));
        out.put("npcs", per);
        Map<String, Long> codes = new TreeMap<>();
        all.stream().filter(e -> ERROR.equals(e.kind())).forEach(e -> codes.merge(e.key(), 1L, Long::sum));
        out.put("errorCodes", codes);
        // 급증 비교: 최근 1시간 fallback 비율 vs window 전체
        Instant hour = now.minus(Duration.ofHours(1));
        List<Event> lastHour = chats.stream().filter(e -> !e.at().isBefore(hour)).toList();
        out.put("lastHour", numbers(lastHour, all.stream().filter(e -> !e.at().isBefore(hour)).toList()));
        out.put("lastLlmAt", chats.stream().filter(e -> "llm".equals(e.key())).map(Event::at).max(Comparator.naturalOrder())
                .map(Instant::toString).orElse(null));
        return out;
    }

    /** 대화 묶음 하나의 숫자. fallback = LLM 대신 노트(llm_fail) + 쉬는 모드에서 노트를 못 찾음(fallback) */
    private static Map<String, Object> numbers(List<Event> chats, List<Event> all) {
        long n = chats.size();
        long llm = chats.stream().filter(e -> "llm".equals(e.key())).count();
        long notes = chats.stream().filter(e -> "notes".equals(e.key())).count();
        long errors = chats.stream().filter(e -> "error".equals(e.key())).count();
        long limited = chats.stream().filter(e -> "limited".equals(e.key())).count();
        Map<String, Long> fails = new TreeMap<>();
        all.stream().filter(e -> LLM_FAIL.equals(e.kind())).forEach(e -> fails.merge(e.key(), 1L, Long::sum));
        long llmFallback = fails.values().stream().mapToLong(Long::longValue).sum();
        long noteMiss = all.stream().filter(e -> FALLBACK.equals(e.kind())).count();
        List<Long> ms = chats.stream().filter(e -> "llm".equals(e.key()) || "notes".equals(e.key())).map(Event::ms).sorted().toList();
        List<Long> llmMs = chats.stream().filter(e -> "llm".equals(e.key())).map(Event::ms).sorted().toList();
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("turns", n);
        m.put("llm", llm);
        m.put("notes", notes);
        m.put("fallback", llmFallback + noteMiss);
        m.put("llmFallback", fails);
        m.put("timeouts", fails.getOrDefault("timeout", 0L));
        m.put("errors", errors);
        m.put("limited", limited);
        m.put("successRate", ratio(llm + notes, n));
        m.put("failRate", ratio(errors, n));
        m.put("fallbackRate", ratio(llmFallback + noteMiss, n));
        m.put("firstP50", pct(ms, 50));
        m.put("firstP95", pct(ms, 95));
        m.put("totalP95", pct(ms, 95));
        m.put("llmP50", pct(llmMs, 50));
        m.put("llmP95", pct(llmMs, 95));
        return m;
    }

    static long pct(List<Long> sorted, int p) {
        if (sorted.isEmpty()) {
            return 0;
        }
        int i = (int) Math.ceil(p / 100.0 * sorted.size()) - 1;
        return sorted.get(Math.max(0, Math.min(sorted.size() - 1, i)));
    }

    private static double ratio(long part, long whole) {
        return whole == 0 ? 0.0 : round((double) part / whole);
    }

    private static double round(double v) {
        return Math.round(v * 1000) / 1000.0;
    }
}
