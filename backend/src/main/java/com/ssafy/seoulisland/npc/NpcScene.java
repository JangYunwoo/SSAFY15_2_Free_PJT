package com.ssafy.seoulisland.npc;

import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * NPC 가 지금 보고 느끼는 세상 (대화 모드 LLM 에게 주는 상황 줄): 섬 시간 · 오늘 날짜 · 섬에 있는 주민 수 · 지금 하는 일 · 기분 · 기운 · 있는 곳 · 오늘 한 일.
 * 시간 · 하는 일 · 기분 · 기운은 주민 상태({@link NpcState}, 설계 4장) 태그를 말로 풀어 쓴다 — 숫자나 태그 이름은 넣지 않는다.
 * 말마다 사용자 말 앞에 붙여 NPC 가 "살아 있는" 것처럼 말하게 한다 (system 은 그대로라 앞부분 캐시가 산다).
 *
 * <p>오늘 한 일은 NPC 마다 최근 3개를 서버 메모리에 둔다. 누구와 했는지는 남기지 않는다 (다른 주민에게 말할 수 있으므로).
 */
final class NpcScene {

    static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");
    static final int KEEP = 3;
    /** 명소에 가서 머무는 시간 (npcWalker.js 의 걷기 + STAY_SECONDS 30초) */
    static final Duration AWAY = Duration.ofSeconds(45);
    private static final String[] WEEK = {"월", "화", "수", "목", "금", "토", "일"};

    /** owner: 같이 다닌 플레이어 (그 사람 화면에서만 주민이 명소에 가 있다, D10) */
    /** played: 같이 놀이 결과 (won · lost, 주민 쪽에서 본 결과), 놀이가 아니면 null */
    record Event(Instant at, String text, String place, java.util.UUID owner, String played) {
    }

    private final Map<String, Deque<Event>> events = new ConcurrentHashMap<>();

    /** NPC 가 한 행동을 오늘 한 일로 남긴다 (손 흔들기 · 행동 없음은 남기지 않음) */
    void record(String npcCode, String action, String place, Instant now, java.util.UUID owner) {
        String text = switch (action) {
            case "go_to" -> "누군가와 " + NpcPersonas.PLACES.getOrDefault(place, place) + "에 다녀왔음";
            case "ride" -> "누군가의 차를 타고 " + NpcPersonas.PLACES.getOrDefault(place, place) + "에 다녀왔음";
            case "follow" -> "누군가를 따라 잠깐 산책했음";
            case "play_won" -> "누군가와 " + played(place) + " 이겼음";
            case "play_lost" -> "누군가와 " + played(place) + " 졌음";
            case "go_home" -> "자리로 돌아왔음";
            default -> null;
        };
        if (text == null) {
            return;
        }
        Deque<Event> q = events.computeIfAbsent(npcCode, k -> new ArrayDeque<>());
        synchronized (q) {
            q.addLast(new Event(now, text, "go_to".equals(action) || "ride".equals(action) ? place : null, owner,
                    action.startsWith("play_") ? action.substring(5) : null));
            while (q.size() > KEEP) {
                q.removeFirst();
            }
        }
    }

    /**
     * 오늘(서울 날짜) 마지막으로 한 같이 놀이 결과 (won · lost), 없으면 null — 쉬는 모드 노트 {@code when.played} 로 "아까 카트 탔어" (설계 12장).
     * 누구와 했는지는 남기지 않는다 (다른 주민에게도 말할 수 있으므로)
     */
    String playedToday(String npcCode, Instant now) {
        Deque<Event> q = events.get(npcCode);
        if (q == null) {
            return null;
        }
        java.time.LocalDate today = now.atZone(SEOUL).toLocalDate();
        synchronized (q) {
            for (java.util.Iterator<Event> it = q.descendingIterator(); it.hasNext(); ) {
                Event e = it.next();
                if (e.played() != null && e.at().atZone(SEOUL).toLocalDate().equals(today)) {
                    return e.played();
                }
            }
        }
        return null;
    }

    /** "카트 타서" · "야구 해서" */
    private static String played(String game) {
        return NpcIntent.GAME_NAMES.getOrDefault(game, game) + ("kart".equals(game) ? " 타서" : " 해서");
    }

    /** 기분 태그 → 말 (calm 은 말하지 않음) */
    static final Map<String, String> MOOD_WORDS = Map.of("down", "기분이 좀 가라앉아 있음", "good", "기분 좋음", "great", "아주 기분 좋음");
    /** 기운 태그 → 말 (ok 는 말하지 않음) */
    static final Map<String, String> ENERGY_WORDS = Map.of("tired", "몸이 좀 피곤함", "lively", "기운이 넘침");

    /**
     * (지금 세상: 저녁 7시 무렵 · 10월 22일 목요일 · 섬에 주민 12명 · 너는 지금 광장 불빛 구경 하는 중 · 기분 좋음 · 오늘 있었던 일: 조금 전 …)
     *
     * @param state      주민 상태 (섬 시계는 서버가 계산 — 브라우저 시계를 믿지 않음)
     * @param population 섬에 들어와 있는 주민 수 (모르면 음수)
     */
    String describe(NpcState.Snapshot state, int population, Instant now) {
        return describe(state, population, now, true, null);
    }

    /**
     * full 이 아니면 지금 하는 일 · 기분 · 기운만 (시간 · 주민 수 · 오늘 일을 매번 주면 상관없는 말에도 "지금은 낮인데" · "사람이 별로 없어"를 끼워 넣었다).
     * 기분 · 기운은 보통(calm · ok)이면 말하지 않는다 — 말투의 바탕이라 다를 때만.
     * asker: 말 건 플레이어. 명소에 같이 간 건 그 사람 화면에서만이라 (D10) 다른 사람에겐 하던 일을 하는 중
     */
    String describe(NpcState.Snapshot state, int population, Instant now, boolean full, java.util.UUID asker) {
        String npcCode = state.code();
        ZonedDateTime today = now.atZone(SEOUL);
        int hour = state.minute() / 60;
        List<String> parts = new ArrayList<>();
        if (full) {
            parts.add(partOfDay(hour) + " " + (hour % 12 == 0 ? 12 : hour % 12) + "시 무렵");
            parts.add(today.getMonthValue() + "월 " + today.getDayOfMonth() + "일 " + WEEK[today.getDayOfWeek().getValue() - 1] + "요일");
        }
        if (full && population >= 0) {
            parts.add(population <= 1 ? "섬이 한산함" : "섬에 주민 " + population + "명");
        }
        List<Event> recent;
        Deque<Event> q = events.get(npcCode);
        if (q == null) {
            recent = List.of();
        } else {
            synchronized (q) {
                recent = List.copyOf(q);
            }
        }
        Event last = recent.isEmpty() ? null : recent.getLast();
        boolean away = last != null && last.place() != null && last.at().isAfter(now.minus(AWAY))
                && (last.owner() == null || last.owner().equals(asker));
        parts.add(away ? "너는 지금 " + NpcPersonas.PLACES.getOrDefault(last.place(), last.place()) + " 앞에 있음" : "너는 지금 " + state.about());
        if (MOOD_WORDS.containsKey(state.tag("mood"))) {
            parts.add(MOOD_WORDS.get(state.tag("mood")));
        }
        if (ENERGY_WORDS.containsKey(state.tag("energy"))) {
            parts.add(ENERGY_WORDS.get(state.tag("energy")));
        }
        List<String> done = recent.stream().filter(e -> e.at().atZone(SEOUL).toLocalDate().equals(today.toLocalDate()))
                .map(e -> ago(e.at(), now) + " " + e.text()).toList();
        if (full && !done.isEmpty()) {
            parts.add("오늘 있었던 일: " + String.join(" / ", done));
        }
        // 6인방 어제 미션 결과 (4번 작업 4단계): 서버가 정한 사실 — LLM 이 바꾸지 않게 상황 줄에 그대로
        NpcCareer.Result career = full ? NpcCareer.yesterday(npcCode, state.day()) : null;
        if (career != null) {
            parts.add("어제 한 일: " + career.line());
            // 돈 · 집 (npc-play-friends 4): 서버 계산 사실 — 액수는 안 알려 줘서 지어내지 않게 비율만
            NpcCareer.Progress p = NpcCareer.progress(npcCode, state.day());
            if (p != null && p.life() != null) {
                parts.add(p.life().line(state.day()));
            }
            // 인생 목표 (설계 ai-npc-world 8-1, S5): 서버 계산 사실 — LLM 이 진행을 지어내지 않게 그대로
            if (p != null && p.quest() != null) {
                parts.add(p.quest().line());
            }
        }
        // 6인방 오늘 만남 (4번 작업 6단계): 계획표에 있는 사실만 — LLM 이 약속을 지어내지 않게
        String meets = full ? meetLine(npcCode, state.day(), state.minute()) : null;
        if (meets != null) {
            parts.add(meets);
        }
        return "(지금 세상: " + String.join(" · ", parts) + ")";
    }

    /**
     * 6인방의 오늘 만남 한 줄 (계획표에서 읽음): "오늘 만남: 저녁 7시 하진욱 (지금 강남 헬스장에서 … 중)".
     * 6인방(목소리 프로필이 있는 주민)이 아니거나 오늘 만남이 없으면 null — 기존 주민 상황 줄은 그대로
     */
    static String meetLine(String code, long day, int minute) {
        if (NpcVoices.find(code).isEmpty()) {
            return null;
        }
        List<String> out = new ArrayList<>();
        for (NpcPlan.Entry e : NpcPlan.of(code, day)) {
            if (e.meet() == null || NpcVoices.find(e.meet()).isEmpty()) {
                continue;
            }
            int h = e.start() / 60;
            String when = e.end() <= minute ? "끝남" : e.covers(minute) ? "지금 만나는 중" : "이따 만날 예정";
            out.add(partOfDay(h) + " " + (h % 12 == 0 ? 12 : h % 12) + "시 " + NpcPeople.of(e.meet()).name() + " (" + when + ", "
                    + NpcPlan.activity(e.id()).about() + ")");
        }
        return out.isEmpty() ? null : "오늘 만남: " + String.join(" / ", out);
    }

    static String partOfDay(int hour) {
        if (hour < 5) {
            return "깊은 밤";
        }
        if (hour < 8) {
            return "이른 아침";
        }
        if (hour < 11) {
            return "아침";
        }
        if (hour < 14) {
            return "한낮";
        }
        if (hour < 17) {
            return "오후";
        }
        if (hour < 20) {
            return "저녁";
        }
        return "밤";
    }

    private static String ago(Instant at, Instant now) {
        long minutes = Duration.between(at, now).toMinutes();
        return minutes < 60 ? "조금 전" : (minutes / 60) + "시간 전";
    }
}
