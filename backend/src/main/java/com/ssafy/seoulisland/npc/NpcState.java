package com.ssafy.seoulisland.npc;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 주민 상태 (설계 4장, D3): "지금 이 주민은 어떤 상태인가". 쉬는 모드 노트 고르기 · 대화 모드 상황 줄 · 버튼 거절이 모두 이걸 본다.
 * <ul>
 *   <li><b>지금 상태</b> (4-2): 섬 시계 + 시간표({@link NpcPeople})로 <b>계산만</b> 한다 — 일정 칸 · 하는 일 · 기운. 모든 화면이 같다</li>
 *   <li><b>기분</b> (4-3): 주민 자신의 기분 하나 (누가 말을 걸어도 같음, D8). 서버 메모리. base(바탕) · target(가려는 기분) · mood(지금 기분)
 *       — 30초마다 target 은 base 로(반감기 실제 20분), mood 는 target 으로(반감기 실제 3분) 천천히 간다. 사건은 target 만 민다:
 *       {@code 크기 × 성격 배율 × (1 − |target|)}. 한 사람 몫은 실제 1시간에 ±0.2 까지 · 같은 사건을 되풀이하면 두 번째 절반 · 세 번째부터 0.
 *       서버를 다시 켜면 base 에서 시작한다 (하룻밤 자고 일어난 셈)</li>
 *   <li><b>태그</b> (4-4): 노트 조건 · LLM 상황 줄은 숫자 대신 태그를 본다. 기분 태그는 경계에 여유(0.05)를 둬서 깜빡이지 않는다</li>
 * </ul>
 * 30초 갱신은 따로 도는 타이머 대신 읽을 때 밀린 30초 칸을 차례로 돌린다 (같은 공식 · 같은 값, 시각을 돌리는 테스트로 고정할 수 있음).
 */
final class NpcState {

    /** 섬 시계 (frontend {@code net.islandMinutes} · {@code QuestService.islandHour} 와 같은 식): 실제 7초 = 섬 10분, 서버 시각 기준, 0초 = 섬 7시 */
    static final double ISLAND_MINUTES_PER_SECOND = 10.0 / 7, ISLAND_START = 7 * 60, DAY = 24 * 60;

    static final Duration TICK = Duration.ofSeconds(30);
    static final Duration TARGET_HALF_LIFE = Duration.ofMinutes(20), MOOD_HALF_LIFE = Duration.ofMinutes(3);
    /** 이보다 오래 아무도 안 봤으면 밀린 칸을 돌리지 않고 base 에서 다시 시작 (그동안 사건이 없었으니 거의 base 에 와 있다) */
    static final Duration FORGET = Duration.ofHours(6);
    /** 한 사람 몫 상한 (설계 4-3): 실제 1시간에 ±0.2 */
    static final Duration PLAYER_WINDOW = Duration.ofHours(1);
    static final double PLAYER_CAP = 0.2;
    /** 사교 기운 (설계 4-1 ei): 실제 10분 안에 서로 다른 플레이어 5명 넘게 말을 걸면 I 주민은 조금 가라앉고, E 주민은 새 사람마다 조금 밝아진다 */
    static final Duration SOCIAL_WINDOW = Duration.ofMinutes(10);
    static final int CROWD = 5;
    static final double SOCIAL = 0.05;

    /** 사건 크기 (설계 4-3 표) */
    static final Map<String, Double> EVENTS = Map.of(
            NpcIntent.PRAISE, 0.15, NpcIntent.THANKS, 0.15, NpcIntent.INSULT, -0.15,
            "dislike", -0.1, "together", 0.2);

    /** 기분 태그 경계 (설계 4-3): 들어가는 값 · 나오는 값 */
    static final double DOWN_IN = -0.35, DOWN_OUT = -0.30, GOOD_IN = 0.30, GOOD_OUT = 0.25, GREAT_IN = 0.65, GREAT_OUT = 0.60;
    static final List<String> MOOD_TAGS = List.of("down", "calm", "good", "great");

    /**
     * 지금 상태 한 장.
     *
     * @param day       섬 날짜 번호 (floor(섬 분 / 1440))
     * @param minute    섬 시계 분 (0~1439)
     * @param slotIndex 오늘 시간표에서 몇 번째 칸
     * @param tags      노트 조건 · 상황 줄에 쓰는 태그 (설계 4-4): time · doing · mood · energy · bond (기본 new, 말 건 사람의 친밀도는 {@link #with} 로) · activity (계획표 행동 id)
     * @param activity  지금 하는 작은 행동 (하루 계획표 {@link NpcPlan}, 4단계) — 있는 곳 · 상황 줄 말
     */
    record Snapshot(String code, long day, int minute, int slotIndex, NpcPeople.Slot slot, double energy, double base,
            double target, double mood, Map<String, String> tags, NpcPlan.Entry activity) {
        /** 상황 줄에 쓰는 '지금 하는 일' 말: 계획표 행동 → 없으면 칸 */
        String about() {
            return activity != null && activity.about() != null ? activity.about() : slot.about();
        }

        String doing() {
            return slot.doing();
        }

        String tag(String name) {
            return tags.get(name);
        }

        /** 같은 상태에 태그를 하나 더 (기억 있음 등) */
        Snapshot with(String name, String value) {
            Map<String, String> t = new LinkedHashMap<>(tags);
            t.put(name, value);
            return new Snapshot(code, day, minute, slotIndex, slot, energy, base, target, mood, Map.copyOf(t), activity);
        }
    }

    /** 주민 한 명의 기분 (서버 메모리) */
    private static final class Mood {
        double target, mood;
        int level = 1; // MOOD_TAGS 번호: calm
        Instant last;
    }

    /** 한 사람이 한 주민의 기분을 민 기록 (실제 1시간 창) */
    private static final class Ledger {
        Instant start;
        double up, down;
        final Map<String, Integer> counts = new HashMap<>();
    }

    private final Clock clock;
    private final Map<String, Mood> moods = new ConcurrentHashMap<>();
    /** "{npc}:{playerId}" → 그 사람 몫 */
    private final Map<String, Ledger> ledgers = new ConcurrentHashMap<>();
    /** 주민 → 마지막으로 본 계획표 행동 ("{날짜}:{시작 분}") — 행동이 바뀌면 끝난 행동의 joy 만큼 기분 + (설계 4-3 자기 일) */
    private final Map<String, NpcPlan.Entry> lastActivity = new ConcurrentHashMap<>();
    /** 주민 → 최근 말 건 플레이어와 시각 (사교 기운) */
    private final Map<String, Map<UUID, Instant>> visitors = new ConcurrentHashMap<>();

    NpcState(Clock clock) {
        this.clock = clock;
    }

    // ---- 섬 시계 ----

    /** 서버 시각 → 섬 분 (날짜를 넘어 계속 셈) */
    static double islandMinutes(Instant now) {
        return ISLAND_START + now.toEpochMilli() / 1000.0 * ISLAND_MINUTES_PER_SECOND;
    }

    static long day(Instant now) {
        return (long) Math.floor(islandMinutes(now) / DAY);
    }

    /** 섬 시계 분 (0~1439) */
    static int minuteOfDay(Instant now) {
        return (int) Math.floor(islandMinutes(now) - day(now) * DAY);
    }

    /** 섬 날짜 · 시각 → 서버 시각 (테스트 · 계획표용) */
    static Instant at(long day, double minuteOfDay) {
        double sec = (day * DAY + minuteOfDay - ISLAND_START) / ISLAND_MINUTES_PER_SECOND;
        return Instant.ofEpochMilli(Math.round(Math.ceil(sec * 1000)));
    }

    // ---- 지금 상태 ----

    Snapshot now(String code) {
        return snapshot(code, clock.instant());
    }

    Snapshot snapshot(String code, Instant now) {
        NpcPeople.Person p = NpcPeople.of(code);
        long day = day(now);
        int minute = minuteOfDay(now);
        int slotIndex = slotIndex(p, minute);
        NpcPeople.Slot slot = p.day().get(slotIndex);
        double energy = energy(p, minute / 60.0);
        NpcPlan.Entry activity = NpcPlan.at(code, day, minute);
        NpcPlan.Entry before = lastActivity.put(code, activity);
        if (before != null && !before.equals(activity)) {
            Double joy = NpcPlan.ACTIVITIES.get(before.id()) == null ? null : NpcPlan.ACTIVITIES.get(before.id()).joy();
            if (joy != null && joy > 0) {
                nudge(code, joy); // 고양이 밥 줌 · 심부름 끝냄 (읽을 때 한 번, 그사이 행동 여럿이 지나갔어도 마지막 하나만)
            }
        }
        double target, mood;
        int level;
        Mood m = mood(code);
        synchronized (m) {
            advance(p, m, now);
            target = m.target;
            mood = m.mood;
            level = m.level;
        }
        Map<String, String> tags = new LinkedHashMap<>();
        tags.put("time", time(minute));
        tags.put("doing", slot.doing());
        tags.put("slot", slot.slot());
        tags.put("mood", MOOD_TAGS.get(level));
        tags.put("energy", energy < 0.35 ? "tired" : energy > 0.75 ? "lively" : "ok");
        tags.put("bond", "new"); // 친밀도는 회원마다 (npc_bonds) → NpcChatService 가 말 건 사람 단계로 바꿔 끼움 (with)
        tags.put("activity", activity.id());
        return new Snapshot(code, day, minute, slotIndex, slot, energy, base(p, now), target, mood, Map.copyOf(tags), activity);
    }

    static int slotIndex(NpcPeople.Person p, int minute) {
        for (int i = 0; i < p.day().size(); i++) {
            if (p.day().get(i).covers(minute)) {
                return i;
            }
        }
        throw new IllegalStateException(p.code() + " 시간표에 빈 시각: " + minute);
    }

    /** 시간대 태그 (설계 4-4) */
    static String time(int minute) {
        int h = minute / 60;
        return h < 5 ? "night" : h < 7 ? "dawn" : h < 11 ? "morning" : h < 14 ? "noon" : h < 17 ? "afternoon" : h < 21 ? "evening" : "night";
    }

    /** 기운 곡선: 점 사이는 직선, 마지막 점 → 다음 날 첫 점으로 이어짐 */
    static double energy(NpcPeople.Person p, double hour) {
        List<List<Double>> pts = p.energy();
        for (int i = 0; i < pts.size(); i++) {
            double h0 = pts.get(i).get(0), v0 = pts.get(i).get(1);
            boolean last = i == pts.size() - 1;
            double h1 = last ? pts.get(0).get(0) + 24 : pts.get(i + 1).get(0), v1 = last ? pts.get(0).get(1) : pts.get(i + 1).get(1);
            double h = hour < pts.get(0).get(0) ? hour + 24 : hour;
            if (h >= h0 && h < h1) {
                return v0 + (v1 - v0) * (h - h0) / (h1 - h0);
            }
        }
        return pts.get(0).get(1);
    }

    /** 바탕 기분 = 성격 + 지금 칸 (+ 잠 설친 날 −0.1), −0.3 ~ +0.3 */
    static double base(NpcPeople.Person p, Instant at) {
        int minute = minuteOfDay(at);
        double b = p.base() + p.day().get(slotIndex(p, minute)).mood() - (restless(p, day(at)) ? 0.1 : 0);
        return Math.max(-0.3, Math.min(0.3, b));
    }

    /** 이 섬 날짜에 잠을 설쳤나 (씨앗 난수, 주민 · 날짜마다 같음) */
    static boolean restless(NpcPeople.Person p, long day) {
        return seeded(p.code(), "restless", String.valueOf(day)) < p.restless();
    }

    // ---- 기분 ----

    private Mood mood(String code) {
        return moods.computeIfAbsent(code, k -> new Mood());
    }

    /** 밀린 30초 칸을 차례로 돌린다 */
    private static void advance(NpcPeople.Person p, Mood m, Instant now) {
        if (m.last == null || now.isAfter(m.last.plus(FORGET))) {
            double b = base(p, now);
            m.target = b;
            m.mood = b;
            m.level = level(1, b);
            m.last = now;
            return;
        }
        double kTarget = 1 - Math.pow(0.5, (double) TICK.toMillis() / TARGET_HALF_LIFE.toMillis());
        double kMood = 1 - Math.pow(0.5, (double) TICK.toMillis() / MOOD_HALF_LIFE.toMillis());
        while (!m.last.plus(TICK).isAfter(now)) {
            m.last = m.last.plus(TICK);
            m.target += (base(p, m.last) - m.target) * kTarget;
            m.mood += (m.target - m.mood) * kMood;
            m.level = level(m.level, m.mood);
        }
    }

    /** 기분 태그 번호 (0 down · 1 calm · 2 good · 3 great). 지금 태그에서 나가려면 경계를 0.05 더 넘어야 한다 (깜빡임 막기) */
    static int level(int prev, double mood) {
        if (mood > GREAT_IN || (prev == 3 && mood >= GREAT_OUT)) {
            return 3;
        }
        if (mood > GOOD_IN || (prev >= 2 && mood >= GOOD_OUT)) {
            return 2;
        }
        if (mood < DOWN_IN || (prev == 0 && mood <= DOWN_OUT)) {
            return 0;
        }
        return 1;
    }

    /**
     * 플레이어와 있었던 일 (설계 4-3): praise · thanks · insult (의도) · dislike (싫은 걸 시킴) · together (같이 다녀옴, 6단계).
     * 한 사람 몫 상한 · 되풀이 줄임을 거친다. 실제로 민 양을 돌려준다
     */
    double event(String code, UUID player, String kind) {
        Double size = EVENTS.get(kind);
        if (size == null) {
            return 0;
        }
        NpcPeople.Person p = NpcPeople.of(code);
        Instant now = clock.instant();
        Ledger l = ledgers.computeIfAbsent(code + ":" + player, k -> new Ledger());
        Mood m = mood(code);
        synchronized (l) {
            if (l.start == null || !now.isBefore(l.start.plus(PLAYER_WINDOW))) {
                l.start = now;
                l.up = 0;
                l.down = 0;
                l.counts.clear();
            }
            int seen = l.counts.merge(kind, 1, Integer::sum) - 1;
            double repeat = seen == 0 ? 1 : seen == 1 ? 0.5 : 0;
            synchronized (m) {
                advance(p, m, now);
                double push = size * multiplier(p, kind) * (1 - Math.abs(m.target)) * repeat;
                push = push >= 0 ? Math.min(push, PLAYER_CAP - l.up) : Math.max(push, -PLAYER_CAP - l.down);
                if (push >= 0) {
                    l.up += push;
                } else {
                    l.down += push;
                }
                m.target = clamp(m.target + push);
                return push;
            }
        }
    }

    /** 성격 배율 (설계 4-1 표): F · T 는 사람 사건 · 자존심은 칭찬 · 놀림 · E 는 같이 다녀옴 · 겁은 싫은(무서운) 일 */
    static double multiplier(NpcPeople.Person p, String kind) {
        double tf = p.axes().tf() > 0 ? 1.3 : p.axes().tf() < 0 ? 0.8 : 1;
        return switch (kind) {
            case NpcIntent.PRAISE, NpcIntent.INSULT -> tf * (1 + p.pride() * 0.3);
            case NpcIntent.THANKS -> tf;
            case "together" -> 1 + p.axes().ei() * 0.3;
            case "dislike" -> 1 + p.timid() * 0.5;
            default -> 1;
        };
    }

    /**
     * 누가 말을 걸었다 (사교 기운, 플레이어 수로 셈 — 한 사람이 여러 마디 해도 한 번). 실제 10분 안의 서로 다른 사람이
     * {@value #CROWD}명을 넘으면 I 주민은 새 사람마다 조금 가라앉고, E 주민은 새 사람마다 조금 밝아진다
     */
    void talked(String code, UUID player) {
        NpcPeople.Person p = NpcPeople.of(code);
        Instant now = clock.instant();
        Map<UUID, Instant> seen = visitors.computeIfAbsent(code, k -> new HashMap<>());
        double push = 0;
        synchronized (seen) {
            seen.values().removeIf(at -> !at.isAfter(now.minus(SOCIAL_WINDOW)));
            boolean fresh = seen.put(player, now) == null;
            double ei = p.axes().ei();
            if (fresh && ei < 0 && seen.size() > CROWD) {
                push = SOCIAL * ei; // ei 가 음수라 −
            } else if (fresh && ei > 0) {
                push = SOCIAL * ei * 0.5;
            }
        }
        if (push != 0) {
            nudge(code, push);
        }
    }

    /**
     * 주민 자기 하루에서 생긴 일 (설계 4-3: 고양이 밥 줌 · 심부름 끝냄 +0.05 ~ +0.1). 계획표 작은 행동({@code joy})이 끝나면 부른다 ({@link #snapshot}).
     * 한 사람 몫 상한과 상관없다
     */
    void nudge(String code, double size) {
        NpcPeople.Person p = NpcPeople.of(code);
        Mood m = mood(code);
        synchronized (m) {
            advance(p, m, clock.instant());
            m.target = clamp(m.target + size * (1 - Math.abs(m.target)));
        }
    }

    /** 테스트용: 기분을 정해 둔다 */
    void force(String code, double target, double mood) {
        NpcPeople.Person p = NpcPeople.of(code);
        Mood m = mood(code);
        synchronized (m) {
            advance(p, m, clock.instant());
            m.target = target;
            m.mood = mood;
            m.level = level(1, mood);
        }
    }

    private static double clamp(double v) {
        return Math.max(-1, Math.min(1, v));
    }

    // ---- 버튼 거절 (설계 10-3) ----

    /** 확률 거절 상한 (설계 14-2 R2): 모든 {@code chance_by} 결과를 여기서 자른다 (처음 보는 사람이 "버튼이 고장 났다"로 읽지 않게) */
    static final double CHANCE_CAP = 0.45;

    Optional<NpcPeople.Refuse> refuse(Snapshot st, UUID player, NpcAction action, String target) {
        return refuse(st, player, action, target, false);
    }

    /**
     * 데이터 거절 조건 ({@code people/{code}.json} 의 refuse) 중 처음 맞는 것. target 은 같이 갈 명소 id 나 놀이 id.
     * 확률 조건({@code chance_by})은 씨앗 난수 {@code (주민, 플레이어, 행동, 섬 날짜, 칸 번호)} — 한 칸 안에서 연타해도 같은 결과.
     * 확률은 {@value #CHANCE_CAP} 에서 자른다. skipChance 면 확률 조건은 건너뛴다 (처음 같이 하기 · 연속 거절 상한, 설계 14-2 9단계)
     */
    Optional<NpcPeople.Refuse> refuse(Snapshot st, UUID player, NpcAction action, String target, boolean skipChance) {
        NpcPeople.Person p = NpcPeople.of(st.code());
        List<String> placeTags = NpcPeople.PLACE_TAGS.getOrDefault(target == null ? "" : target, List.of());
        for (NpcPeople.Refuse r : p.refuse()) {
            NpcPeople.Cond c = r.cond();
            if (!fits(c, st, st.doing(), st.slot().slot(), st.tag("time"), st.day(), action)) {
                continue;
            }
            if (c.place_tag() != null && c.place_tag().stream().noneMatch(placeTags::contains)) {
                continue;
            }
            if (c.chance_by() != null) {
                if (skipChance) {
                    continue;
                }
                double chance = Math.min(CHANCE_CAP, NpcPeople.eval(c.chance_by(), vars(p, st)));
                double roll = seeded(st.code(), String.valueOf(player), action.name(), String.valueOf(st.day()), String.valueOf(st.slotIndex()));
                if (roll >= chance) {
                    continue;
                }
            }
            return Optional.of(r);
        }
        return Optional.empty();
    }

    /**
     * 미리 보이기 (설계 14-2 9단계): 확률 · 같이 갈 곳과 상관없이 지금 이 행동을 막는 거절 조건 (처음 맞는 것).
     * 대화창을 열 때 버튼을 회색으로 · 풀리는 시각과 함께 보인다
     */
    Optional<NpcPeople.Refuse> fixed(Snapshot st, NpcAction action) {
        return fixedAt(NpcPeople.of(st.code()), st, action, st.doing(), st.slot().slot(), st.tag("time"), st.day());
    }

    private static Optional<NpcPeople.Refuse> fixedAt(NpcPeople.Person p, Snapshot st, NpcAction action, String doing, String slot,
            String time, long day) {
        for (NpcPeople.Refuse r : p.refuse()) {
            NpcPeople.Cond c = r.cond();
            if (c.place_tag() == null && c.chance_by() == null && fits(c, st, doing, slot, time, day, action)) {
                return Optional.of(r);
            }
        }
        return Optional.empty();
    }

    /** 거절 조건이 (그 시각의 하는 일 · 칸 · 시간대 · 날짜로) 맞나. 확률 · 장소는 안 본다. 기분 · 기운 · 친밀도는 지금 값 */
    private static boolean fits(NpcPeople.Cond c, Snapshot st, String doing, String slot, String time, long day, NpcAction action) {
        return in(c.doing(), doing) && in(c.slot(), slot) && in(c.time(), time) && in(c.mood(), st.tag("mood"))
                && in(c.energy(), st.tag("energy")) && in(c.action(), action.name())
                && (c.bond_below() == null || NpcPeople.BONDS.indexOf(st.tag("bond")) < NpcPeople.BONDS.indexOf(c.bond_below()))
                && (c.dayoff() == null || c.dayoff() == dayOff(day));
    }

    /** 시간대 태그가 바뀌는 섬 시각 (분, {@link #time}) */
    private static final List<Integer> TIME_MARKS = List.of(0, 5 * 60, 7 * 60, 11 * 60, 14 * 60, 17 * 60, 21 * 60);
    /** 풀리는 시각을 찾는 폭 (섬 날짜) — 쉬는 날(이레마다)까지 닿게 */
    static final int CLEAR_DAYS = 8;

    /**
     * 시간 때문에 막힌 거절이 풀리는 때 (설계 14-2 9단계 "아침 5시부터 (약 2분)"). only 가 있으면 그 조건의 시간 칸이 안 맞게 되는 때 (확률 거절의 '언제'),
     * 없으면 확률 아닌 거절({@link #fixed})이 하나도 안 맞게 되는 때. 칸 · 시간대가 바뀌는 시각만 차례로 본다. {@value #CLEAR_DAYS}일 안에 없으면 null
     */
    Instant clear(Snapshot st, NpcAction action, NpcPeople.Refuse only) {
        NpcPeople.Person p = NpcPeople.of(st.code());
        java.util.TreeSet<Integer> marks = new java.util.TreeSet<>(TIME_MARKS);
        for (NpcPeople.Slot s : p.day()) {
            marks.add(s.fromMinute() % (int) DAY);
            marks.add(s.toMinute() % (int) DAY);
        }
        for (int d = 0; d < CLEAR_DAYS; d++) {
            long day = st.day() + d;
            for (int m : marks) {
                if (d == 0 && m <= st.minute()) {
                    continue;
                }
                NpcPeople.Slot s = p.day().get(slotIndex(p, m));
                boolean blocked = only != null ? fits(only.cond(), st, s.doing(), s.slot(), time(m), day, action)
                        : fixedAt(p, st, action, s.doing(), s.slot(), time(m), day).isPresent();
                if (!blocked) {
                    return at(day, m);
                }
            }
        }
        return null;
    }

    /** 섬 시각 말 (거절 대사 {@code {until}}): "아침 다섯 시" · "오후 두 시 반" */
    static String words(Instant at) {
        int m = minuteOfDay(at);
        int h = m / 60, min = m % 60;
        return period(h) + " " + HOURS.get(h % 12) + " 시" + (min >= 30 ? " 반" : "");
    }

    /** 버튼 문구에 쓰는 섬 시각 (숫자): "아침 5시" · "오후 2시 30분" */
    static String label(Instant at) {
        int m = minuteOfDay(at);
        int h = m / 60, min = m % 60;
        return period(h) + " " + (h % 12 == 0 ? 12 : h % 12) + "시" + (min > 0 ? " " + min + "분" : "");
    }

    /** 섬 시계 "HH:mm" */
    static String clock(Instant at) {
        int m = minuteOfDay(at);
        return String.format("%02d:%02d", m / 60, m % 60);
    }

    private static final List<String> HOURS = List.of("열두", "한", "두", "세", "네", "다섯", "여섯", "일곱", "여덟", "아홉", "열", "열한");

    private static String period(int h) {
        return h < 5 ? "새벽" : h < 9 ? "아침" : h < 12 ? "오전" : h == 12 ? "낮" : h < 18 ? "오후" : h < 21 ? "저녁" : "밤";
    }

    static Map<String, Double> vars(NpcPeople.Person p, Snapshot st) {
        return Map.of("ei", p.axes().ei(), "sn", p.axes().sn(), "tf", p.axes().tf(), "jp", p.axes().jp(),
                "timid", p.timid(), "pride", p.pride(), "energy", st == null ? 0.5 : st.energy(), "mood", st == null ? 0 : st.mood(),
                "dayoff", st != null && dayOff(st.day()) ? 1.0 : 0.0);
    }

    /** 쉬는 날 (섬 날짜 이레마다 하루, 거절 확률 식 {@code dayoff}) */
    static boolean dayOff(long day) {
        return Math.floorMod(day, 7) == 0;
    }

    private static boolean in(List<String> allowed, String value) {
        return allowed == null || allowed.contains(value);
    }

    /** 씨앗 난수 [0, 1): 같은 재료 → 같은 값 (서버를 다시 켜도 같음) */
    static double seeded(String... parts) {
        try {
            byte[] h = MessageDigest.getInstance("SHA-256").digest(String.join("|", parts).getBytes(StandardCharsets.UTF_8));
            return (ByteBuffer.wrap(h).getLong() >>> 11) / (double) (1L << 53);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
