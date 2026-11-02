package com.ssafy.seoulisland.npc;

import java.time.Clock;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import com.ssafy.seoulisland.npc.NpcLlm.Message;

/**
 * 주민 생각 — AI 가 다음에 할 일 고르기 (설계 ai-npc-world 8-2 · 8-3 · 8-5, S7). OpenMMO 의 뇌(의도) · 몸(실행) · 심판(검증) 나누기를 따른다.
 * <ul>
 *   <li><b>번갈아</b>: 한 번에 한 주민만, AI 주민 16명을 돌아가며 ({@link #tick} 한 번 = 한 주민)</li>
 *   <li><b>한가할 때만</b>: {@link NpcChatService#idle()} — AI 가 켜져 있고 대화 자리가 절반 넘게 비었을 때. 요청은 낮은 줄({@link NpcLlm#think})</li>
 *   <li><b>뇌</b>: 그 주민의 다음 계획표 줄이 속한 칸의 후보 행동(직업 · 성격대로 짜인 {@code pick}) 중 하나를 고른다 — MBTI 의 고르는 버릇 · 인생 목표 · 기분을 보고</li>
 *   <li><b>심판</b>: 후보 안에 있나 · 같은 시각에 같은 행동을 AI 로 고른 다른 주민이 {@link #CROWD} 명 이상인가 — 통과해야 계획표에 들어간다</li>
 *   <li><b>몸</b>: 계획표 한 줄의 행동만 바꾸고({@link NpcPlan#override}) 섬에 알린다 — 화면은 계획표를 다시 받아 그 자리로 걷는다 (모든 화면 같은 자리)</li>
 *   <li>AI 가 꺼져 있거나 바쁘거나 · 시간 초과 · 이상한 대답이면 아무것도 안 바꾼다 → 알고리즘 계획표 그대로 (주민은 멈추지 않는다)</li>
 * </ul>
 * 고른 것 · 이유 · 심판 결과는 {@link #log()} (관리자 "주민 생각 일지", 8-5).
 */
@Component
class NpcBrain {

    private static final Logger log = LoggerFactory.getLogger(NpcBrain.class);

    /** 같은 시각 같은 행동을 AI 로 고를 수 있는 다른 주민 수 (넘으면 다시 고르지 않고 그대로) */
    static final int CROWD = 2;
    /** 이만큼(섬 분) 뒤에 시작하는 줄부터 고른다 — 화면이 계획표를 다시 받을 틈 */
    static final int LEAD = 10;
    /** 생각 일지 길이 */
    static final int LOG = 200;

    private final NpcLlm llm;
    private final NpcChatService chat;
    private final Clock clock;
    private final Deque<Map<String, Object>> diary = new ArrayDeque<>();
    private int turn;
    private boolean enabled = true;
    private com.ssafy.seoulisland.ops.role.MainJobGate mainJobGate;

    @Autowired
    NpcBrain(NpcLlm llm, NpcChatService chat) {
        this(llm, chat, Clock.systemUTC());
    }

    NpcBrain(NpcLlm llm, NpcChatService chat, Clock clock) {
        this.llm = llm;
        this.chat = chat;
        this.clock = clock;
    }

    /** 설정 스위치 (기본 켜짐 · 시험 프로필은 끔 — 진짜 Ollama 를 부르지 않게) */
    @org.springframework.beans.factory.annotation.Value("${app.npc.brain:true}")
    void configured(boolean on) {
        enabled(on);
    }

    @Autowired(required = false)
    void mainJobGate(com.ssafy.seoulisland.ops.role.MainJobGate gate) {
        this.mainJobGate = gate;
    }

    /** 관리자 스위치 (끄면 알고리즘 계획표만) */
    synchronized void enabled(boolean on) {
        this.enabled = on;
    }

    synchronized boolean enabled() {
        return enabled;
    }

    /** 20초마다 한 주민 (섬 하루 17분 · 16명 → 한 주민이 약 5분마다 한 번 AI 로 고른다). main 노드에서만 (계획표 덮어쓰기는 서버 메모리) */
    @Scheduled(fixedDelayString = "${app.npc.brain-every:20000}", initialDelay = 30_000)
    void scheduled() {
        if (mainJobGate != null && !mainJobGate.enabled()) {
            return;
        }
        try {
            tick();
        } catch (RuntimeException e) {
            log.warn("npc.brain 실패: {}", e.getClass().getSimpleName());
        }
    }

    /** 한 주민 차례 — 고른 결과 (안 했으면 null) */
    Map<String, Object> tick() {
        if (!enabled() || !chat.idle()) {
            return null;
        }
        List<String> codes = NpcBondStore.SIX.stream().sorted().toList();
        if (codes.isEmpty()) {
            return null;
        }
        String code;
        synchronized (this) {
            code = codes.get(Math.floorMod(turn++, codes.size()));
        }
        return think(code);
    }

    /** 이 주민의 다음 줄을 AI 로 고른다 */
    Map<String, Object> think(String code) {
        Instant now = clock.instant();
        long day = NpcState.day(now);
        int minute = NpcState.minuteOfDay(now);
        NpcPlan.Entry next = NpcPlan.of(code, day).stream()
                .filter(e -> e.start() >= minute + LEAD && e.meet() == null && !"sleep".equals(e.doing()) && !NpcPlan.overridden(code, day, e.start()))
                .findFirst().orElse(null);
        if (next == null) {
            return null;
        }
        NpcPeople.Person person = NpcPeople.of(code);
        NpcPeople.Slot slot = person.day().stream().filter(s -> s.slot().equals(next.slot())).findFirst().orElse(null);
        List<String> candidates = slot == null ? List.of() : slot.pick().stream().filter(NpcPlan.ACTIVITIES::containsKey).distinct().toList();
        if (candidates.size() < 2) {
            return null;
        }
        String raw;
        try {
            raw = llm.think(prompt(person, next, candidates, day, minute));
        } catch (RuntimeException e) {
            return note(code, day, next, candidates, null, null, "error:" + e.getClass().getSimpleName());
        }
        String pick = field(raw, "pick");
        String why = field(raw, "why");
        if (pick == null || !candidates.contains(pick)) {
            return note(code, day, next, candidates, pick, why, "rejected:not_a_candidate");
        }
        if (pick.equals(next.id())) {
            return note(code, day, next, candidates, pick, why, "kept");
        }
        if (NpcPlan.crowd(code, day, next.start(), next.end(), pick) >= CROWD) {
            return note(code, day, next, candidates, pick, why, "rejected:crowd");
        }
        NpcPlan.override(code, day, next.start(), pick);
        chat.planChanged(code, day);
        return note(code, day, next, candidates, pick, why, "applied");
    }

    /** 뇌에게 줄 말: 누구 · 성격의 고르는 버릇 · 인생 목표 · 지금 · 후보 (id 와 하는 일) → JSON { pick, why } */
    static List<Message> prompt(NpcPeople.Person p, NpcPlan.Entry next, List<String> candidates, long day, int minute) {
        NpcMbti.Type type = NpcMbti.of(p.mbti());
        NpcCareer.Quest quest = NpcCareer.quest(p.code(), day);
        StringBuilder sys = new StringBuilder();
        sys.append("너는 '").append(p.name()).append("'의 머릿속이야. 이 사람이 다음에 할 일을 후보 중에서 하나만 고른다.\n");
        if (type != null) {
            sys.append("- 고르는 버릇: ").append(type.decide()).append("\n");
        }
        if (quest != null) {
            sys.append("- ").append(quest.line()).append(" (목표에 가까워지는 일을 조금 더 좋아한다)\n");
        }
        sys.append("- 후보에 없는 일은 고를 수 없다. 대답은 JSON 한 줄만: {\"pick\": \"후보 id\", \"why\": \"한 문장 이유\"}");
        StringBuilder user = new StringBuilder();
        user.append("지금 섬 시각 ").append(String.format("%02d:%02d", minute / 60, minute % 60))
                .append(" · 다음 시간 ").append(String.format("%02d:%02d", next.start() / 60, next.start() % 60))
                .append(" (").append(next.doing()).append(" 시간)\n후보:\n");
        for (String id : candidates) {
            user.append("- ").append(id).append(": ").append(NpcPlan.activity(id).about()).append("\n");
        }
        return List.of(new Message("system", sys.toString()), new Message("user", user.toString()));
    }

    private static final Pattern FIELD = Pattern.compile("\"(pick|why)\"\\s*:\\s*\"([^\"]{0,200})\"");

    /** JSON 비슷한 대답에서 칸 하나 (모르면 null) */
    static String field(String raw, String name) {
        if (raw == null) {
            return null;
        }
        Matcher m = FIELD.matcher(raw);
        while (m.find()) {
            if (m.group(1).equals(name)) {
                return m.group(2).strip();
            }
        }
        return null;
    }

    private Map<String, Object> note(String code, long day, NpcPlan.Entry next, List<String> candidates, String pick, String why, String result) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("at", clock.instant().toString());
        m.put("npc", code);
        m.put("day", day);
        m.put("start", next.start());
        m.put("was", next.id());
        m.put("candidates", candidates);
        m.put("pick", pick);
        m.put("why", why);
        m.put("result", result);
        synchronized (diary) {
            diary.addFirst(m);
            while (diary.size() > LOG) {
                diary.removeLast();
            }
        }
        log.info("npc.brain npc={} start={} was={} pick={} result={}", code, next.start(), next.id(), pick, result);
        return m;
    }

    /** 주민 생각 일지 (최신 먼저) — 관리자 화면 (8-5) */
    List<Map<String, Object>> log() {
        synchronized (diary) {
            return new ArrayList<>(diary);
        }
    }
}
