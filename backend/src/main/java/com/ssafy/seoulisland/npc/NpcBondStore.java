package com.ssafy.seoulisland.npc;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 주민 친밀도 (설계 9장, 회원 한 명 · 주민 하나). 실제 구현은 {@link NpcBonds} (DB), 테스트는 {@link Local} (메모리).
 * 점수 규칙은 둘이 같은 {@link #apply} 를 쓴다:
 * <ul>
 *   <li>대화 +2 — 섬 하루({@link NpcState#day}) 1번까지. <b>대화 모드 · 쉬는 모드 똑같이</b> (GPU 상태가 관계를 바꾸지 않게). 이때 만남 수 +1</li>
 *   <li>동행 끝 +5 · 같이 놀이 +5 · 부탁 들어줌 +3 · 약속 지킴 +2 · 칭찬 +1 · 무례 −3 (0 아래로는 안 내려감)</li>
 *   <li>같이 하기 수락은 점수 없이 횟수만 센다 ({@code together}) — 0 이면 처음이라 확률 거절을 건너뛴다 (설계 14-2 9단계)</li>
 *   <li>오르는 점수는 실제 하루(서울)에 +{@value #DAY_CAP} 까지 (11단계: 부탁이 생겨 +10 → +15, 친구 실제 3일 · 단짝 7일 목표)</li>
 *   <li>{@value #FADE_DAYS}일 만나지 않으면 단계 하나 내려감 (기억 지우기 {@link NpcMemories#KEEP_DAYS} 와 같은 날 수).
 *       읽을 때는 내려간 단계로 보이고, 다음 만남 때 점수를 내려간 단계의 바닥으로 맞춘다</li>
 * </ul>
 * <p>6인방({@link #SIX})은 숨겨진 10단계 규칙 {@link Rule#TEN} (4번 작업 5단계): 바닥 {0,10,30,60,100,150,200,260,320,380} · 하루 +30 ·
 * 14일마다 한 단계 내림(Lv5 아래로는 안 내림) · 연속 방문 +3 (3일째부터, 실제 하루 1번) · 기억 맞추기 +3 (실제 하루 1번) · 취향 +6 · 부탁 +4.
 * 바깥(화면 · /npcs/bonds · 다른 코드)에는 10단계를 4단계 이름으로 매핑해서만 보인다 (Lv1 new · Lv2~3 known · Lv4~6 friend · Lv7~10 close).
 */
interface NpcBondStore {

    /** 단계 (설계 4-4 · 9장) · 단계마다 바닥 점수 */
    List<String> STAGES = NpcPeople.BONDS;
    int[] FLOORS = {0, 10, 40, 100};
    int DAY_CAP = 15;
    int FADE_DAYS = 90;
    ZoneId SEOUL = ZoneId.of("Asia/Seoul");

    /** 점수가 바뀌는 일 → 크기. together 는 점수 없이 같이 하기 수락 횟수만 (처음 같이 하기 판단) */
    String TALK = "talk", COMPANION = "companion", PLAY = "play", PRAISE = "praise", INSULT = "insult", PROMISE = "promise",
            TOGETHER = "together", REQUEST = "request";
    Map<String, Integer> POINTS = Map.of(TALK, 2, COMPANION, 5, PLAY, 5, PRAISE, 1, INSULT, -3, PROMISE, 2, TOGETHER, 0, REQUEST, 3);
    /** 6인방만: 취향 행동 (동행 · 놀이 · 칭찬 · 부탁이 그 주민 likes 에 맞음, +5 대신 +6) · 연속 방문 · 기억 맞추기 */
    String LIKED = "liked", STREAK = "streak", RECALL = "recall";

    /** 10단계 규칙을 쓰는 6인방 */
    /** AI 주민 (예전 6인방 → 설계 ai-npc-world S4 의 16명): people 파일의 {@code "llm": true} 로 정해진다 */
    java.util.Set<String> SIX = NpcPeople.llmCodes();

    /**
     * 점수 규칙 하나. floors: 단계 바닥 · stageAt: 단계 → 바깥에 보이는 4단계 번호 · fadeFloor: 오래 안 와도 이 단계 아래로는 안 내림
     * (이미 그 아래면 그대로) · streak: 연속 방문 · 기억 맞추기를 세나
     */
    record Rule(int[] floors, int dayCap, int fadeDays, int fadeFloor, int[] stageAt, Map<String, Integer> points, boolean streak) {
        static final Rule FOUR = new Rule(FLOORS, DAY_CAP, FADE_DAYS, 0, new int[] {0, 1, 2, 3}, POINTS, false);
        static final Rule TEN = new Rule(new int[] {0, 10, 30, 60, 100, 150, 200, 260, 320, 380}, 30, 14, 4,
                new int[] {0, 1, 1, 2, 2, 2, 3, 3, 3, 3}, tenPoints(), true);

        private static Map<String, Integer> tenPoints() {
            Map<String, Integer> m = new java.util.HashMap<>(POINTS);
            m.put(REQUEST, 4);
            m.put(LIKED, 6);
            m.put(STREAK, 3);
            m.put(RECALL, 3);
            return Map.copyOf(m);
        }

        int levelOf(int score) {
            int level = 0;
            for (int i = 0; i < floors.length; i++) {
                if (score >= floors[i]) {
                    level = i;
                }
            }
            return level;
        }

        /** 바깥 4단계 하나의 바닥 점수 (수첩의 다음 단계까지 진행도) */
        int stageFloor(int stage) {
            for (int i = 0; i < stageAt.length; i++) {
                if (stageAt[i] == stage) {
                    return floors[i];
                }
            }
            return floors[floors.length - 1];
        }
    }

    /** 이 주민의 점수 규칙 (6인방이면 10단계) */
    static Rule rule(String npcCode) {
        return npcCode != null && SIX.contains(npcCode) ? Rule.TEN : Rule.FOUR;
    }

    /**
     * 한 사람과 한 주민의 사이.
     *
     * @param talkDay   대화 점수를 마지막으로 받은 섬 날짜 (−1 = 없음)
     * @param gainDate  gainToday 를 센 실제 날짜 (서울)
     * @param gainToday 그날 오른 점수
     * @param together  같이 하기를 받아들인 횟수 (동행 · 놀이 · 약속, 설계 14-2 9단계: 0 이면 첫 같이 하기는 확률 거절 없음)
     */
    record Bond(int score, int metCount, Instant lastMetAt, long talkDay, LocalDate gainDate, int gainToday, int together,
            int streakDays, LocalDate streakDate, LocalDate recallDate) {
        static final Bond NONE = new Bond(0, 0, null, -1, null, 0, 0);

        Bond(int score, int metCount, Instant lastMetAt, long talkDay, LocalDate gainDate, int gainToday) {
            this(score, metCount, lastMetAt, talkDay, gainDate, gainToday, 0);
        }

        Bond(int score, int metCount, Instant lastMetAt, long talkDay, LocalDate gainDate, int gainToday, int together) {
            this(score, metCount, lastMetAt, talkDay, gainDate, gainToday, together, 0, null, null);
        }

        /** 지금 단계 (오래 안 만났으면 내려간 단계) — 기존 4단계 규칙 */
        String stage(Instant now) {
            return stage(Rule.FOUR, now);
        }

        int level(Instant now) {
            return level(Rule.FOUR, now);
        }

        /** 바깥에 보이는 4단계 이름 (10단계 규칙이면 매핑) */
        String stage(Rule rule, Instant now) {
            return STAGES.get(rule.stageAt()[level(rule, now)]);
        }

        /** 규칙의 단계 번호 (0부터, 10단계면 0~9 = Lv1~10). 오래 안 만났으면 내려간 단계 (fadeFloor 아래로는 안 내림) */
        int level(Rule rule, Instant now) {
            int base = rule.levelOf(score);
            int fade = lastMetAt == null ? 0 : (int) Math.max(0, Duration.between(lastMetAt, now).toDays() / rule.fadeDays());
            return base <= rule.fadeFloor() ? base : Math.max(rule.fadeFloor(), base - fade);
        }
    }

    static int levelOf(int score) {
        int level = 0;
        for (int i = 0; i < FLOORS.length; i++) {
            if (score >= FLOORS[i]) {
                level = i;
            }
        }
        return level;
    }

    /** 일(kinds)을 차례로 반영한 새 사이 (기존 4단계 규칙). day: 지금 섬 날짜 */
    static Bond apply(Bond b, List<String> kinds, long day, Instant now) {
        return apply(Rule.FOUR, b, kinds, day, now);
    }

    /** 일(kinds)을 규칙대로 반영한 새 사이. 10단계 규칙이면 대화(talk) 때 연속 방문을 세고, 기억 맞추기는 실제 하루 1번 */
    static Bond apply(Rule rule, Bond b, List<String> kinds, long day, Instant now) {
        int score = b.score();
        int level = b.level(rule, now);
        if (level < rule.levelOf(score)) {
            score = rule.floors()[level]; // 오래 안 만나 내려간 단계를 점수에 반영
        }
        LocalDate today = now.atZone(SEOUL).toLocalDate();
        int gained = today.equals(b.gainDate()) ? b.gainToday() : 0;
        int met = b.metCount();
        int together = b.together();
        long talkDay = b.talkDay();
        int streak = b.streakDays();
        LocalDate streakDate = b.streakDate();
        LocalDate recallDate = b.recallDate();
        List<String> all = new java.util.ArrayList<>();
        for (String kind : kinds) {
            if (!rule.streak()) {
                all.add(kind);
                continue;
            }
            if (RECALL.equals(kind)) {
                if (today.equals(recallDate)) {
                    continue; // 기억 맞추기는 실제 하루 1번
                }
                recallDate = today;
            }
            all.add(kind);
            if (TALK.equals(kind) && !today.equals(streakDate)) {
                // 연속 방문 (서울 실제 날짜): 어제도 왔으면 +1, 아니면 1부터. 3일째부터 그날 한 번 +3
                streak = today.minusDays(1).equals(streakDate) ? streak + 1 : 1;
                streakDate = today;
                if (streak >= 3) {
                    all.add(STREAK);
                }
            }
        }
        for (String kind : all) {
            Integer points = rule.points().get(kind);
            if (points == null) {
                continue;
            }
            if (TOGETHER.equals(kind)) {
                together++;
                continue;
            }
            if (TALK.equals(kind)) {
                if (talkDay == day) {
                    continue; // 섬 하루 1번
                }
                talkDay = day;
                met++;
            }
            if (points > 0) {
                int add = Math.min(points, Math.max(0, rule.dayCap() - gained));
                gained += add;
                score += add;
            } else {
                score = Math.max(0, score + points);
            }
        }
        return new Bond(score, met, now, talkDay, today, gained, together, streak, streakDate, recallDate);
    }

    Bond load(UUID playerId, String npcCode);

    /** 일을 반영하고 새 사이를 돌려준다 */
    Bond record(UUID playerId, String npcCode, List<String> kinds, long day);

    /** 이 회원과 주민들의 지금 단계 (만난 적 없는 주민은 빠짐 = new) */
    Map<String, String> stages(UUID playerId);

    /** 메모리에 두는 친밀도 (테스트 · DB 없는 실행). 규칙은 같다 */
    final class Local implements NpcBondStore {
        private final Clock clock;
        final Map<String, Bond> rows = new ConcurrentHashMap<>();

        Local(Clock clock) {
            this.clock = clock;
        }

        @Override
        public Bond load(UUID playerId, String npcCode) {
            return rows.getOrDefault(playerId + ":" + npcCode, Bond.NONE);
        }

        @Override
        public Bond record(UUID playerId, String npcCode, List<String> kinds, long day) {
            return rows.compute(playerId + ":" + npcCode,
                    (k, old) -> apply(rule(npcCode), old == null ? Bond.NONE : old, kinds, day, clock.instant()));
        }

        @Override
        public Map<String, String> stages(UUID playerId) {
            Map<String, String> out = new LinkedHashMap<>();
            rows.forEach((k, b) -> {
                if (k.startsWith(playerId + ":")) {
                    String code = k.substring(k.indexOf(':') + 1);
                    out.put(code, b.stage(rule(code), clock.instant()));
                }
            });
            return out;
        }
    }
}
